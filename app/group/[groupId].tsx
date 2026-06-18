import { Feather } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Image } from "expo-image";
import { Video, ResizeMode } from "expo-av";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "@/components/Avatar";
import { useAuth } from "@/contexts/AuthContext";
import { useSocket } from "@/contexts/SocketContext";
import { useApi } from "@/hooks/useApi";
import { useFileUpload } from "@/hooks/useFileUpload";
import { useColors } from "@/hooks/useColors";

const API_BASE = `https://${process.env.EXPO_PUBLIC_DOMAIN}`;

const STICKER_CATEGORIES = [
  { label: "😊", stickers: ["😀","😂","🥹","😍","🥰","😎","🤩","😜","🤔","😴","😤","🥺","😭","😱","🤯","🫠","😏","🥳","🫶","😇"] },
  { label: "🎉", stickers: ["🎉","🎊","🎈","✨","🔥","💥","🌟","⭐","🏆","🎯","🎀","🎁","🪄","🎆","🥂","🍾","👑","🎸","🎤","🎭"] },
  { label: "❤️", stickers: ["❤️","🧡","💛","💚","💙","💜","🖤","🤍","💕","💞","💓","💗","💖","💝","💘","💟","🫀","💌","🌹","😘"] },
  { label: "🐱", stickers: ["🐱","🐶","🐼","🐨","🦊","🐸","🦁","🐯","🐧","🦋","🐙","🦈","🐬","🦄","🦖","🦜","🐝","🦋","🐺","🦔"] },
  { label: "🍕", stickers: ["🍕","🍔","🌮","🍣","🍜","🍦","🎂","🍩","🍪","🧁","🍫","🍓","🍔","☕","🧃","🥤","🍹","🌭","🥗","🍿"] },
  { label: "👍", stickers: ["👍","👎","👋","🤝","🙌","🤙","✌️","🤞","👏","🫶","💪","🙏","🤜","💯","✅","❌","🔑","💡","🚀","🌈"] },
];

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

function isPureEmoji(str: string): boolean {
  if (!str || str.trim().length === 0) return false;
  const emojiRegex = /^(\p{Emoji_Presentation}|\p{Extended_Pictographic}|\s)+$/u;
  return emojiRegex.test(str.trim()) && str.trim().length <= 8;
}

interface GroupMessage {
  id: number;
  groupId: number;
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
  sender: { id: number; displayName: string; avatarUrl: string | null };
}

interface Member {
  id: number;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  isOnline: boolean;
  role: string;
}

interface Group {
  id: number;
  name: string;
  description: string | null;
  avatarUrl: string | null;
  isAnnouncement: boolean;
  createdBy: number;
  members: Member[];
  createdAt: string;
}

function GroupMessageContent({ msg, isMine, colors }: { msg: GroupMessage; isMine: boolean; colors: any }) {
  const type = msg.messageType ?? "text";
  const fileUrl = getFileUrl(msg.fileUrl);

  if (type === "image") {
    return (
      <TouchableOpacity onPress={() => fileUrl && Linking.openURL(fileUrl)} activeOpacity={0.9}>
        <Image source={{ uri: fileUrl }} style={{ width: 200, height: 150, borderRadius: 10 }} contentFit="cover" />
      </TouchableOpacity>
    );
  }
  if (type === "video") {
    return (
      <Video source={{ uri: fileUrl }} style={{ width: 200, height: 130, borderRadius: 10 }} useNativeControls resizeMode={ResizeMode.CONTAIN} />
    );
  }
  if (type === "document") {
    return (
      <TouchableOpacity onPress={() => fileUrl && Linking.openURL(fileUrl)} activeOpacity={0.8} style={{ flexDirection: "row", alignItems: "center", gap: 10, minWidth: 150 }}>
        <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: isMine ? "rgba(255,255,255,0.2)" : "#f3f4f6", alignItems: "center", justifyContent: "center" }}>
          <Feather name="file-text" size={16} color={isMine ? "#fff" : "#6366f1"} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13, color: isMine ? "#fff" : colors.foreground, fontFamily: "Inter_500Medium" }} numberOfLines={2}>{msg.fileName ?? "Document"}</Text>
          {msg.fileSize ? <Text style={{ fontSize: 10, color: isMine ? "rgba(255,255,255,0.6)" : colors.mutedForeground }}>{formatFileSize(msg.fileSize)}</Text> : null}
        </View>
        <Feather name="download" size={14} color={isMine ? "rgba(255,255,255,0.6)" : colors.mutedForeground} />
      </TouchableOpacity>
    );
  }
  if (type === "location") {
    const lat = Number(msg.locationLat);
    const lng = Number(msg.locationLng);
    const mapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;
    return (
      <TouchableOpacity onPress={() => Linking.openURL(mapsUrl)} activeOpacity={0.8}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Feather name="map-pin" size={14} color={isMine ? "#fca5a5" : "#ef4444"} />
          <Text style={{ fontSize: 14, fontFamily: "Inter_500Medium", color: isMine ? "#fff" : colors.foreground }}>{msg.locationName ?? "Location"}</Text>
        </View>
        <Text style={{ fontSize: 10, color: isMine ? "rgba(255,255,255,0.6)" : colors.mutedForeground, marginTop: 2 }}>
          {isNaN(lat) ? "" : `${lat.toFixed(5)}, ${lng.toFixed(5)}`}
        </Text>
      </TouchableOpacity>
    );
  }

  if (isPureEmoji(msg.content)) {
    return <Text style={{ fontSize: 36, lineHeight: 44 }}>{msg.content}</Text>;
  }
  return (
    <Text style={[styles.msgText, { color: isMine ? "#fff" : colors.bubbleReceivedForeground }]}>
      {msg.isDeleted ? "🚫 Deleted" : msg.content}
    </Text>
  );
}

export default function GroupChatScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const gId = Number(groupId);
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user: authUser } = useAuth();
  const { socket } = useSocket();
  const { apiFetch } = useApi();
  const { uploadFile, isUploading, uploadProgress } = useFileUpload();

  const [group, setGroup] = useState<Group | null>(null);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showStickerPanel, setShowStickerPanel] = useState(false);
  const [stickerCategory, setStickerCategory] = useState(0);

  useEffect(() => {
    async function load() {
      try {
        const [grp, msgs] = await Promise.all([
          apiFetch<Group>(`/api/groups/${gId}`),
          apiFetch<GroupMessage[]>(`/api/groups/${gId}/messages?limit=50`),
        ]);
        setGroup(grp);
        setMessages(msgs);
      } catch {
        Alert.alert("Error", "Failed to load group chat");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [gId]);

  useEffect(() => {
    if (!socket) return;

    function onNewGroupMessage(payload: { message: GroupMessage } | GroupMessage) {
      const msg = "message" in payload && payload.message ? payload.message : payload as GroupMessage;
      if (msg.groupId === gId) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [{ ...msg }, ...prev];
        });
      }
    }

    socket.on("new_group_message", onNewGroupMessage);
    return () => { socket.off("new_group_message", onNewGroupMessage); };
  }, [socket, gId]);

  async function sendPayload(body: Record<string, unknown>) {
    await apiFetch(`/api/groups/${gId}/messages`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }

  async function handleSend() {
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    setText("");
    try {
      await sendPayload({ content, messageType: "text" });
    } catch {
      setText(content);
      Alert.alert("Error", "Failed to send message");
    } finally {
      setSending(false);
    }
  }

  async function handleSendSticker(emoji: string) {
    setShowStickerPanel(false);
    try {
      await sendPayload({ content: emoji, messageType: "text" });
    } catch {
      Alert.alert("Error", "Failed to send sticker");
    }
  }

  async function handleFileUpload(uri: string, name: string, mimeType: string, size: number | undefined, type: "image" | "video" | "audio" | "document") {
    setShowAttachMenu(false);
    try {
      const result = await uploadFile({ uri, name, mimeType, size });
      await sendPayload({
        content: "",
        messageType: type,
        fileUrl: result.objectPath,
        fileName: result.fileName,
        fileMimeType: result.fileMimeType,
        fileSize: result.fileSize,
      });
    } catch (err: any) {
      Alert.alert("Upload failed", err.message ?? "Could not upload file");
    }
  }

  function showAttachOptions() {
    setShowStickerPanel(false);
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: ["Cancel", "📷 Photo / Video", "🎵 Audio", "📄 Document"], cancelButtonIndex: 0 },
        (i) => {
          if (i === 1) pickMedia();
          if (i === 2) pickAudio();
          if (i === 3) pickDocument();
        }
      );
    } else {
      setShowAttachMenu(true);
    }
  }

  async function pickMedia() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") { Alert.alert("Permission required", "Please allow photo library access."); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], quality: 0.85 });
    if (result.canceled) return;
    const asset = result.assets[0];
    const isVideo = asset.type === "video";
    const mimeType = asset.mimeType ?? (isVideo ? "video/mp4" : "image/jpeg");
    const name = asset.fileName ?? `media-${Date.now()}.${isVideo ? "mp4" : "jpg"}`;
    await handleFileUpload(asset.uri, name, mimeType, asset.fileSize, isVideo ? "video" : "image");
  }

  async function pickAudio() {
    const result = await DocumentPicker.getDocumentAsync({ type: "audio/*", copyToCacheDirectory: true });
    if (result.canceled) return;
    const asset = result.assets[0];
    await handleFileUpload(asset.uri, asset.name, asset.mimeType ?? "audio/mpeg", asset.size, "audio");
  }

  async function pickDocument() {
    const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
    if (result.canceled) return;
    const asset = result.assets[0];
    await handleFileUpload(asset.uri, asset.name, asset.mimeType ?? "application/octet-stream", asset.size, "document");
  }

  const topPad = Platform.OS === "web" ? 67 : insets.top;

  const renderItem = useCallback(
    ({ item }: { item: GroupMessage }) => {
      const isMine = item.senderId === authUser?.id;
      const time = new Date(item.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      return (
        <View style={[styles.msgRow, isMine ? styles.msgMine : styles.msgTheirs]}>
          {!isMine && <Avatar uri={item.sender.avatarUrl} name={item.sender.displayName} size={30} />}
          <View style={styles.msgContent}>
            {!isMine && (
              <Text style={[styles.senderName, { color: colors.primary }]}>{item.sender.displayName}</Text>
            )}
            <View style={[styles.bubble, {
              backgroundColor: isMine ? colors.bubble : colors.bubbleReceived,
              borderBottomRightRadius: isMine ? 4 : 18,
              borderBottomLeftRadius: isMine ? 18 : 4,
            }]}>
              <GroupMessageContent msg={item} isMine={isMine} colors={colors} />
            </View>
            <Text style={[styles.msgTime, { color: colors.mutedForeground }]}>{time}</Text>
          </View>
        </View>
      );
    },
    [authUser?.id, colors]
  );

  if (loading) {
    return (
      <View style={[styles.container, styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: topPad + 8, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Feather name="arrow-left" size={22} color={colors.primary} />
        </TouchableOpacity>
        <Avatar uri={group?.avatarUrl} name={group?.name} size={38} />
        <View style={styles.headerInfo}>
          <Text style={[styles.headerName, { color: colors.foreground }]} numberOfLines={1}>{group?.name}</Text>
          <Text style={[styles.headerSub, { color: colors.mutedForeground }]}>{group?.members?.length ?? "..."} members</Text>
        </View>
        <TouchableOpacity style={[styles.membersBtn, { backgroundColor: colors.muted }]} onPress={() => setShowMembers(true)}>
          <Feather name="users" size={18} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior="padding" keyboardVerticalOffset={0}>
        <FlatList
          data={messages}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderItem}
          inverted
          contentContainerStyle={styles.list}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          scrollEnabled
          showsVerticalScrollIndicator={false}
        />

        {/* Upload progress */}
        {isUploading && (
          <View style={[styles.uploadBar, { backgroundColor: colors.muted, borderTopColor: colors.border }]}>
            <ActivityIndicator color={colors.primary} size="small" />
            <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
              <View style={[styles.progressFill, { width: `${uploadProgress}%` as any, backgroundColor: colors.primary }]} />
            </View>
            <Text style={{ fontSize: 12, color: colors.mutedForeground, minWidth: 32 }}>{uploadProgress}%</Text>
          </View>
        )}

        {/* Sticker panel */}
        {showStickerPanel && (
          <View style={[styles.stickerPanel, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
            <View style={[styles.stickerTabs, { borderBottomColor: colors.border }]}>
              {STICKER_CATEGORIES.map((cat, i) => (
                <TouchableOpacity key={i} onPress={() => setStickerCategory(i)}
                  style={[styles.stickerTab, i === stickerCategory && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}>
                  <Text style={{ fontSize: 20 }}>{cat.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <ScrollView horizontal={false} showsVerticalScrollIndicator={false} style={{ maxHeight: 180 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", padding: 8 }}>
                {STICKER_CATEGORIES[stickerCategory].stickers.map((emoji, i) => (
                  <TouchableOpacity key={i} onPress={() => handleSendSticker(emoji)} style={styles.stickerItem}>
                    <Text style={{ fontSize: 28 }}>{emoji}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        {/* Attach menu (Android) */}
        {showAttachMenu && (
          <View style={[styles.attachMenu, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
            {[
              { icon: "image" as const, label: "Photo / Video", color: "#3b82f6", action: () => { setShowAttachMenu(false); pickMedia(); } },
              { icon: "music" as const, label: "Audio File", color: "#10b981", action: () => { setShowAttachMenu(false); pickAudio(); } },
              { icon: "file-text" as const, label: "Document", color: "#f59e0b", action: () => { setShowAttachMenu(false); pickDocument(); } },
            ].map((item) => (
              <TouchableOpacity key={item.label} onPress={item.action} style={styles.attachItem}>
                <View style={[styles.attachIcon, { backgroundColor: item.color + "22" }]}>
                  <Feather name={item.icon} size={20} color={item.color} />
                </View>
                <Text style={[{ fontSize: 11, fontFamily: "Inter_400Regular", textAlign: "center" }, { color: colors.foreground }]}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        <View style={[styles.inputBar, { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 8), borderTopColor: colors.border, backgroundColor: colors.background }]}>
          <TouchableOpacity
            onPress={showAttachOptions}
            disabled={isUploading}
            style={[styles.iconBtn, { backgroundColor: colors.muted }]}
          >
            <Feather name="paperclip" size={18} color={colors.mutedForeground} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => { setShowAttachMenu(false); setShowStickerPanel((v) => !v); }}
            disabled={isUploading}
            style={[styles.iconBtn, { backgroundColor: showStickerPanel ? colors.primary + "22" : colors.muted }]}
          >
            <Text style={{ fontSize: 18 }}>😊</Text>
          </TouchableOpacity>

          <TextInput
            style={[styles.textInput, { color: colors.foreground, backgroundColor: colors.muted, borderColor: colors.border }]}
            placeholder="Message group..."
            placeholderTextColor={colors.mutedForeground}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={2000}
            onFocus={() => { setShowStickerPanel(false); setShowAttachMenu(false); }}
          />

          <TouchableOpacity
            style={[styles.sendBtn, { backgroundColor: text.trim() ? colors.primary : colors.muted, opacity: sending ? 0.6 : 1 }]}
            onPress={handleSend}
            disabled={!text.trim() || sending}
          >
            {sending ? <ActivityIndicator color="#fff" size="small" /> : (
              <Feather name="send" size={18} color={text.trim() ? "#fff" : colors.mutedForeground} />
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* Members modal */}
      <Modal visible={showMembers} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowMembers(false)}>
        <View style={[styles.modalContainer, { backgroundColor: colors.background }]}>
          <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>Members ({group?.members?.length ?? 0})</Text>
            <TouchableOpacity onPress={() => setShowMembers(false)} style={styles.modalClose}>
              <Feather name="x" size={22} color={colors.foreground} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.membersList}>
            {group?.members?.map((member) => (
              <View key={member.id} style={[styles.memberRow, { borderBottomColor: colors.border }]}>
                <Avatar uri={member.avatarUrl} name={member.displayName} size={42} online={member.isOnline} />
                <View style={styles.memberInfo}>
                  <Text style={[styles.memberName, { color: colors.foreground }]}>{member.displayName}</Text>
                  <Text style={[styles.memberUsername, { color: colors.mutedForeground }]}>@{member.username}</Text>
                </View>
                {member.role === "admin" && (
                  <View style={[styles.roleBadge, { backgroundColor: colors.primary + "22" }]}>
                    <Text style={[styles.roleText, { color: colors.primary }]}>Admin</Text>
                  </View>
                )}
                {member.isOnline && <View style={styles.onlineDot} />}
              </View>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row", alignItems: "center", paddingHorizontal: 12,
    paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth, gap: 10,
  },
  backBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  headerInfo: { flex: 1 },
  headerName: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  headerSub: { fontSize: 12, fontFamily: "Inter_400Regular" },
  membersBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  list: { paddingVertical: 12, gap: 8 },
  msgRow: { flexDirection: "row", alignItems: "flex-end", paddingHorizontal: 12, gap: 8 },
  msgMine: { justifyContent: "flex-end" },
  msgTheirs: { justifyContent: "flex-start" },
  msgContent: { maxWidth: "75%", gap: 2 },
  senderName: { fontSize: 12, fontFamily: "Inter_600SemiBold", marginLeft: 4 },
  bubble: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  msgText: { fontSize: 15, fontFamily: "Inter_400Regular", lineHeight: 21 },
  msgTime: { fontSize: 10, fontFamily: "Inter_400Regular", marginLeft: 4 },
  uploadBar: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 14, paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth, gap: 8,
  },
  progressTrack: { flex: 1, height: 4, borderRadius: 2, overflow: "hidden" },
  progressFill: { height: 4, borderRadius: 2 },
  stickerPanel: { borderTopWidth: StyleSheet.hairlineWidth },
  stickerTabs: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth },
  stickerTab: { flex: 1, alignItems: "center", paddingVertical: 10 },
  stickerItem: { width: "20%", alignItems: "center", paddingVertical: 8 },
  attachMenu: {
    flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12, paddingVertical: 12, gap: 8,
  },
  attachItem: { flex: 1, alignItems: "center", gap: 6 },
  attachIcon: { width: 48, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  inputBar: {
    flexDirection: "row", alignItems: "flex-end",
    paddingHorizontal: 10, paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth, gap: 6,
  },
  iconBtn: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  textInput: {
    flex: 1, borderWidth: 1, borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: Platform.OS === "ios" ? 10 : 8,
    fontSize: 15, fontFamily: "Inter_400Regular", maxHeight: 120,
  },
  sendBtn: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  // Modal
  modalContainer: { flex: 1 },
  modalHeader: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: { fontSize: 18, fontFamily: "Inter_600SemiBold" },
  modalClose: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  membersList: { paddingVertical: 8 },
  memberRow: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 20, paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth, gap: 12,
  },
  memberInfo: { flex: 1 },
  memberName: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  memberUsername: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 1 },
  roleBadge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  roleText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  onlineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#22c55e" },
});
