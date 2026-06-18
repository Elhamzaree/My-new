import { Feather } from "@expo/vector-icons";
import { Audio } from "expo-av";
import { Image } from "expo-image";
import { Video, ResizeMode } from "expo-av";
import React, { useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  Alert,
  Linking,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useColors } from "@/hooks/useColors";

const API_BASE = `https://${process.env.EXPO_PUBLIC_DOMAIN}`;

function getFileUrl(path: string | null | undefined): string {
  if (!path) return "";
  if (path.startsWith("http")) return path;
  if (path.startsWith("/objects/")) return `${API_BASE}/api/storage${path}`;
  return path;
}

function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatAudioTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function isPureEmoji(str: string): boolean {
  if (!str || str.trim().length === 0) return false;
  const emojiRegex = /^(\p{Emoji_Presentation}|\p{Extended_Pictographic}|\s)+$/u;
  return emojiRegex.test(str.trim()) && str.trim().length <= 8;
}

export type ReactionMap = Record<string, { count: number; userIds: number[] }>;

export interface Message {
  id: number;
  senderId: number;
  content: string;
  createdAt: string;
  isEdited?: boolean;
  isDeleted?: boolean;
  messageType?: string;
  fileUrl?: string | null;
  fileName?: string | null;
  fileMimeType?: string | null;
  fileSize?: number | null;
  locationLat?: number | string | null;
  locationLng?: number | string | null;
  locationName?: string | null;
  status?: "sent" | "delivered" | "read";
  replyToMessage?: {
    id: number;
    senderId: number;
    content: string;
    messageType?: string;
    fileName?: string | null;
  } | null;
  reactions?: ReactionMap;
}

interface Props {
  message: Message;
  isMine: boolean;
  myUserId?: number;
  onEdit?: (message: Message) => void;
  onDelete?: (message: Message) => void;
  onReply?: (message: Message) => void;
  onReact?: (message: Message, emoji: string) => void;
  onLongPress?: () => void;
}

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥"];

function AudioPlayer({ url, isMine }: { url: string; isMine: boolean }) {
  const colors = useColors();
  const soundRef = useRef<Audio.Sound | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    return () => {
      soundRef.current?.unloadAsync().catch(() => {});
    };
  }, []);

  async function toggle() {
    try {
      if (!soundRef.current) {
        await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });
        const { sound, status } = await Audio.Sound.createAsync(
          { uri: url },
          { shouldPlay: true }
        );
        soundRef.current = sound;
        if (status.isLoaded) setDuration(status.durationMillis ?? 0);
        sound.setOnPlaybackStatusUpdate((s) => {
          if (!s.isLoaded) return;
          setPosition(s.positionMillis);
          setPlaying(s.isPlaying);
          if (s.didJustFinish) {
            setPlaying(false);
            setPosition(0);
          }
        });
        setPlaying(true);
      } else {
        const status = await soundRef.current.getStatusAsync();
        if (!status.isLoaded) return;
        if (status.isPlaying) {
          await soundRef.current.pauseAsync();
        } else {
          if (status.positionMillis >= (status.durationMillis ?? 0) - 100) {
            await soundRef.current.replayAsync();
          } else {
            await soundRef.current.playAsync();
          }
        }
      }
    } catch {
      Alert.alert("Playback error", "Could not play this audio.");
    }
  }

  const progress = duration > 0 ? position / duration : 0;
  const bubbleFg = isMine ? "rgba(255,255,255,0.8)" : "#888";
  const activeFg = isMine ? "rgba(255,255,255,1)" : "#6366f1";
  const trackBg = isMine ? "rgba(255,255,255,0.25)" : "#e5e7eb";

  return (
    <View style={audioStyles.row}>
      <TouchableOpacity onPress={toggle} style={[audioStyles.playBtn, { backgroundColor: isMine ? "rgba(255,255,255,0.2)" : "#f3f4f6" }]}>
        <Feather name={playing ? "pause" : "play"} size={18} color={isMine ? "#fff" : "#6366f1"} />
      </TouchableOpacity>
      <View style={audioStyles.trackWrap}>
        <View style={[audioStyles.track, { backgroundColor: trackBg }]}>
          <View style={[audioStyles.trackFill, { width: `${Math.round(progress * 100)}%` as any, backgroundColor: activeFg }]} />
        </View>
        <View style={audioStyles.timesRow}>
          <Text style={{ fontSize: 10, color: bubbleFg }}>{formatAudioTime(position)}</Text>
          <Text style={{ fontSize: 10, color: bubbleFg }}>{duration > 0 ? formatAudioTime(duration) : "--:--"}</Text>
        </View>
      </View>
    </View>
  );
}

const audioStyles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, minWidth: 180 },
  playBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  trackWrap: { flex: 1, gap: 4 },
  track: { height: 4, borderRadius: 2, overflow: "hidden" },
  trackFill: { height: 4, borderRadius: 2 },
  timesRow: { flexDirection: "row", justifyContent: "space-between" },
});

function MessageContent({ message, isMine }: { message: Message; isMine: boolean }) {
  const colors = useColors();
  const type = message.messageType ?? "text";
  const fileUrl = getFileUrl(message.fileUrl);

  if (type === "image") {
    return (
      <TouchableOpacity onPress={() => fileUrl && Linking.openURL(fileUrl)} activeOpacity={0.9}>
        {message.content ? (
          <Text style={{ color: isMine ? "#fff" : colors.foreground, fontSize: 14, marginBottom: 6 }}>{message.content}</Text>
        ) : null}
        <Image
          source={{ uri: fileUrl }}
          style={{ width: 220, height: 165, borderRadius: 10 }}
          contentFit="cover"
        />
      </TouchableOpacity>
    );
  }

  if (type === "video") {
    return (
      <View>
        {message.content ? (
          <Text style={{ color: isMine ? "#fff" : colors.foreground, fontSize: 14, marginBottom: 6 }}>{message.content}</Text>
        ) : null}
        <Video
          source={{ uri: fileUrl }}
          style={{ width: 220, height: 140, borderRadius: 10 }}
          useNativeControls
          resizeMode={ResizeMode.CONTAIN}
        />
      </View>
    );
  }

  if (type === "audio" || type === "voice") {
    return <AudioPlayer url={fileUrl} isMine={isMine} />;
  }

  if (type === "document") {
    return (
      <TouchableOpacity
        onPress={() => fileUrl && Linking.openURL(fileUrl)}
        activeOpacity={0.8}
        style={{ flexDirection: "row", alignItems: "center", gap: 10, minWidth: 160 }}
      >
        <View style={[{ width: 38, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center" }, { backgroundColor: isMine ? "rgba(255,255,255,0.2)" : "#f3f4f6" }]}>
          <Feather name="file-text" size={18} color={isMine ? "#fff" : "#6366f1"} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontFamily: "Inter_500Medium", color: isMine ? "#fff" : colors.foreground }} numberOfLines={2}>
            {message.fileName ?? "Document"}
          </Text>
          {message.fileSize ? (
            <Text style={{ fontSize: 11, color: isMine ? "rgba(255,255,255,0.65)" : colors.mutedForeground }}>
              {formatFileSize(message.fileSize)}
            </Text>
          ) : null}
        </View>
        <Feather name="download" size={16} color={isMine ? "rgba(255,255,255,0.7)" : colors.mutedForeground} />
      </TouchableOpacity>
    );
  }

  if (type === "location") {
    const lat = Number(message.locationLat);
    const lng = Number(message.locationLng);
    const mapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;
    return (
      <TouchableOpacity onPress={() => Linking.openURL(mapsUrl)} activeOpacity={0.8}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 2 }}>
          <Feather name="map-pin" size={16} color={isMine ? "#fca5a5" : "#ef4444"} />
          <Text style={{ fontSize: 14, fontFamily: "Inter_500Medium", color: isMine ? "#fff" : colors.foreground }}>
            {message.locationName ?? "Location"}
          </Text>
        </View>
        <Text style={{ fontSize: 11, fontFamily: "Inter_400Regular", color: isMine ? "rgba(255,255,255,0.65)" : colors.mutedForeground, marginTop: 2 }}>
          {isNaN(lat) ? "" : `${lat.toFixed(5)}, ${lng.toFixed(5)}`}
        </Text>
        <Text style={{ fontSize: 11, color: isMine ? "rgba(255,255,255,0.5)" : "#6366f1", marginTop: 2 }}>
          Tap to open in Maps
        </Text>
      </TouchableOpacity>
    );
  }

  // Default: text / sticker
  const isSticker = isPureEmoji(message.content);
  if (isSticker) {
    return (
      <Text style={{ fontSize: 42, lineHeight: 52 }}>{message.content}</Text>
    );
  }
  return (
    <Text style={{ fontSize: 15, lineHeight: 21, fontFamily: "Inter_400Regular", color: isMine ? "#fff" : colors.foreground }}>
      {message.content}
    </Text>
  );
}

export function MessageBubble({ message, isMine, myUserId, onEdit, onDelete, onReply, onReact, onLongPress }: Props) {
  const colors = useColors();

  const time = new Date(message.createdAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  function handleLongPress() {
    if (onLongPress) { onLongPress(); return; }
    if (message.isDeleted) return;
    const actions: string[] = [];
    if (onReact) actions.push("React");
    if (onReply) actions.push("Reply");
    if (isMine && message.messageType === "text" && onEdit) actions.push("Edit");
    if (isMine && onDelete) actions.push("Delete");
    if (actions.length === 0) return;

    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ["Cancel", ...actions],
          cancelButtonIndex: 0,
          destructiveButtonIndex: actions.indexOf("Delete") >= 0 ? actions.indexOf("Delete") + 1 : undefined,
        },
        (buttonIndex) => {
          if (buttonIndex === 0) return;
          const action = actions[buttonIndex - 1];
          if (action === "React") showReactionPicker();
          if (action === "Reply") onReply?.(message);
          if (action === "Edit") onEdit?.(message);
          if (action === "Delete") confirmDelete();
        }
      );
    } else {
      Alert.alert(
        "Message",
        undefined,
        [
          ...(onReact ? [{ text: "React 👍", onPress: () => showReactionPicker() }] : []),
          ...(onReply ? [{ text: "Reply", onPress: () => onReply!(message) }] : []),
          ...(isMine && message.messageType === "text" && onEdit
            ? [{ text: "Edit", onPress: () => onEdit!(message) }]
            : []),
          ...(isMine && onDelete
            ? [{ text: "Delete", style: "destructive" as const, onPress: confirmDelete }]
            : []),
          { text: "Cancel", style: "cancel" as const },
        ]
      );
    }
  }

  function showReactionPicker() {
    if (!onReact) return;
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: ["Cancel", ...QUICK_REACTIONS], cancelButtonIndex: 0 },
        (i) => { if (i > 0) onReact(message, QUICK_REACTIONS[i - 1]); }
      );
    } else {
      Alert.alert(
        "React with",
        undefined,
        [
          ...QUICK_REACTIONS.map((emoji) => ({
            text: emoji,
            onPress: () => onReact(message, emoji),
          })),
          { text: "Cancel", style: "cancel" as const },
        ]
      );
    }
  }

  function confirmDelete() {
    Alert.alert(
      "Delete message?",
      "This will delete the message for everyone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => onDelete?.(message) },
      ]
    );
  }

  const reactions = message.reactions ? Object.entries(message.reactions).filter(([, v]) => v.count > 0) : [];
  const isSticker = !message.isDeleted && (message.messageType === "text" || !message.messageType) && isPureEmoji(message.content);

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onLongPress={handleLongPress}
      delayLongPress={350}
      style={[styles.row, isMine ? styles.rowMine : styles.rowTheirs]}
    >
      <View style={{ maxWidth: "82%" }}>
        <View
          style={[
            isSticker ? styles.stickerBubble : styles.bubble,
            !isSticker && {
              backgroundColor: isMine ? colors.bubble : colors.bubbleReceived,
              borderRadius: 18,
              borderBottomRightRadius: isMine ? 4 : 18,
              borderBottomLeftRadius: isMine ? 18 : 4,
            },
          ]}
        >
          {/* Reply preview */}
          {message.replyToMessage && !message.isDeleted && (
            <View style={[styles.replyBar, { borderLeftColor: isMine ? "rgba(255,255,255,0.5)" : colors.primary }]}>
              <Text style={[styles.replyText, { color: isMine ? "rgba(255,255,255,0.75)" : colors.mutedForeground }]} numberOfLines={1}>
                {message.replyToMessage.content || message.replyToMessage.fileName || "Attachment"}
              </Text>
            </View>
          )}

          {message.isDeleted ? (
            <Text style={[styles.deleted, { color: isMine ? "rgba(255,255,255,0.5)" : colors.mutedForeground }]}>
              🚫 Message deleted
            </Text>
          ) : (
            <MessageContent message={message} isMine={isMine} />
          )}

          {!isSticker && (
            <View style={styles.meta}>
              {message.isEdited && !message.isDeleted && (
                <Text style={[styles.edited, { color: isMine ? "rgba(255,255,255,0.6)" : colors.mutedForeground }]}>
                  edited
                </Text>
              )}
              <Text style={[styles.time, { color: isMine ? "rgba(255,255,255,0.7)" : colors.mutedForeground }]}>
                {time}
              </Text>
              {isMine && (
                <Feather
                  name={
                    message.status === "read"
                      ? "check-circle"
                      : message.status === "delivered"
                      ? "check"
                      : "clock"
                  }
                  size={11}
                  color={message.status === "read" ? "#22c55e" : "rgba(255,255,255,0.7)"}
                  style={{ marginLeft: 3 }}
                />
              )}
            </View>
          )}
        </View>

        {/* Reactions */}
        {reactions.length > 0 && (
          <View style={[styles.reactionsRow, isMine ? styles.reactionsRight : styles.reactionsLeft]}>
            {reactions.map(([emoji, { count, userIds }]) => {
              const iReacted = myUserId != null && userIds.includes(myUserId);
              return (
                <TouchableOpacity
                  key={emoji}
                  onPress={() => onReact?.(message, emoji)}
                  style={[
                    styles.reactionPill,
                    {
                      backgroundColor: iReacted ? colors.primary + "22" : colors.muted,
                      borderColor: iReacted ? colors.primary + "55" : colors.border,
                    },
                  ]}
                >
                  <Text style={{ fontSize: 13 }}>{emoji}</Text>
                  <Text style={{ fontSize: 11, color: colors.foreground, marginLeft: 3 }}>{count}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 12, paddingVertical: 2, flexDirection: "row" },
  rowMine: { justifyContent: "flex-end" },
  rowTheirs: { justifyContent: "flex-start" },
  bubble: { maxWidth: "100%", paddingHorizontal: 14, paddingVertical: 9 },
  stickerBubble: { paddingHorizontal: 4, paddingVertical: 2 },
  replyBar: { borderLeftWidth: 3, paddingLeft: 8, marginBottom: 6 },
  replyText: { fontSize: 12, fontFamily: "Inter_400Regular", fontStyle: "italic" },
  deleted: { fontSize: 14, fontStyle: "italic", fontFamily: "Inter_400Regular" },
  meta: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", marginTop: 4, gap: 3 },
  time: { fontSize: 11, fontFamily: "Inter_400Regular" },
  edited: { fontSize: 10, fontFamily: "Inter_400Regular", fontStyle: "italic" },
  reactionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 4 },
  reactionsLeft: { justifyContent: "flex-start" },
  reactionsRight: { justifyContent: "flex-end" },
  reactionPill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
  },
});
