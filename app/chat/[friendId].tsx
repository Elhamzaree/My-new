import { Feather } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { Audio } from "expo-av";
import { router, useLocalSearchParams } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "@/components/Avatar";
import { Message, MessageBubble, ReactionMap } from "@/components/MessageBubble";
import { useAuth } from "@/contexts/AuthContext";
import { useSocket } from "@/contexts/SocketContext";
import { useApi } from "@/hooks/useApi";
import { useFileUpload } from "@/hooks/useFileUpload";
import { useColors } from "@/hooks/useColors";
import {
  getDraft,
  getMessages,
  insertMessage,
  markMessageDeleted,
  markMessageEdited,
  setDraft,
  upsertConversation,
} from "@/lib/localDb";

const STICKER_CATEGORIES = [
  { label: "😊", stickers: ["😀","😂","🥹","😍","🥰","😎","🤩","😜","🤔","😴","😤","🥺","😭","😱","🤯","🫠","😏","🥳","🫶","😇"] },
  { label: "🎉", stickers: ["🎉","🎊","🎈","✨","🔥","💥","🌟","⭐","🏆","🎯","🎀","🎁","🪄","🎆","🥂","🍾","👑","🎸","🎤","🎭"] },
  { label: "❤️", stickers: ["❤️","🧡","💛","💚","💙","💜","🖤","🤍","💕","💞","💓","💗","💖","💝","💘","💟","🫀","💌","🌹","😘"] },
  { label: "🐱", stickers: ["🐱","🐶","🐼","🐨","🦊","🐸","🦁","🐯","🐧","🦋","🐙","🦈","🐬","🦄","🦖","🦜","🐝","🦋","🐺","🦔"] },
  { label: "🍕", stickers: ["🍕","🍔","🌮","🍣","🍜","🍦","🎂","🍩","🍪","🧁","🍫","🍓","🍔","☕","🧃","🥤","🍹","🌭","🥗","🍿"] },
  { label: "👍", stickers: ["👍","👎","👋","🤝","🙌","🤙","✌️","🤞","👏","🫶","💪","🙏","🤜","💯","✅","❌","🔑","💡","🚀","🌈"] },
];

interface Friend {
  id: number;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  isOnline: boolean;
}

function apiMsgToLocal(msg: any, fId: number) {
  return {
    id: msg.id,
    friendId: fId,
    senderId: msg.senderId,
    content: msg.content ?? "",
    isEdited: msg.isEdited ?? false,
    isDeleted: msg.isDeleted ?? false,
    status: (msg.status as string) ?? "sent",
    createdAt: msg.createdAt,
  };
}

function localToMsg(r: ReturnType<typeof getMessages>[0]): Message {
  return {
    id: r.id,
    senderId: r.senderId,
    content: r.content,
    isEdited: r.isEdited,
    isDeleted: r.isDeleted,
    messageType: "text",
    status: r.status as "sent" | "delivered" | "read" | undefined,
    createdAt: r.createdAt,
  };
}

export default function ChatScreen() {
  const { friendId } = useLocalSearchParams<{ friendId: string }>();
  const fId = Number(friendId);
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { socket, onlineUsers } = useSocket();
  const { apiFetch } = useApi();
  const { uploadFile, isUploading, uploadProgress } = useFileUpload();

  const [friend, setFriend] = useState<Friend | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [reactions, setReactions] = useState<Record<number, ReactionMap>>({});
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [isTyping, setIsTyping] = useState(false);

  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);

  // Panels
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showStickerPanel, setShowStickerPanel] = useState(false);
  const [stickerCategory, setStickerCategory] = useState(0);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [locationData, setLocationData] = useState<{ lat: number; lng: number; name: string } | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationName, setLocationName] = useState("My Location");

  // Voice recording
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const recordingRef = useRef<Audio.Recording | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Block state
  const [isBlocked, setIsBlocked] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  useEffect(() => {
    apiFetch<{ id: number; blockedUser: { id: number } }[]>("/api/friends/blocks")
      .then((blocks) => setIsBlocked(blocks.some((b) => b.blockedUser.id === fId)))
      .catch(() => {});
  }, [fId]);

  function handleBlockToggle() {
    setShowMoreMenu(false);
    if (isBlocked) {
      Alert.alert("Unblock User", `Unblock ${friend?.displayName}?`, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Unblock",
          onPress: () =>
            apiFetch(`/api/friends/blocks/${fId}`, { method: "DELETE" })
              .then(() => setIsBlocked(false))
              .catch(() => Alert.alert("Error", "Failed to unblock user")),
        },
      ]);
    } else {
      Alert.alert("Block User", `Block ${friend?.displayName}? They won't be able to message you.`, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Block",
          style: "destructive",
          onPress: () =>
            apiFetch("/api/friends/blocks", { method: "POST", body: JSON.stringify({ blockedId: fId }) })
              .then(() => setIsBlocked(true))
              .catch(() => Alert.alert("Error", "Failed to block user")),
        },
      ]);
    }
  }

  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<TextInput>(null);

  const isOnline = onlineUsers.has(fId) || friend?.isOnline;

  useEffect(() => {
    const localRows = getMessages(fId, 50);
    if (localRows.length > 0) {
      setMessages(localRows.map(localToMsg));
      setLoading(false);
    }

    async function syncFromApi() {
      try {
        const [friendData, apiMsgs] = await Promise.all([
          apiFetch<Friend>(`/api/users/${fId}`),
          apiFetch<Message[]>(`/api/messages/${fId}?limit=50`),
        ]);
        setFriend(friendData);
        for (const m of apiMsgs) insertMessage(apiMsgToLocal(m, fId));
        if (apiMsgs.length > 0) {
          const last = apiMsgs[0];
          upsertConversation({
            friendId: fId,
            friendDisplayName: friendData.displayName,
            friendUsername: friendData.username,
            friendAvatarUrl: friendData.avatarUrl,
            lastMessageContent: last.content,
            lastMessageSenderId: last.senderId,
            lastMessageAt: last.createdAt,
            unreadCount: 0,
          });
        }
        // Initialize reactions from messages
        const initReactions: Record<number, ReactionMap> = {};
        for (const m of apiMsgs as any[]) {
          if (m.reactions && Object.keys(m.reactions).length > 0) {
            initReactions[m.id] = m.reactions;
          }
        }
        setReactions(initReactions);
        setMessages(apiMsgs);
        setHasMore(apiMsgs.length === 50);
      } catch {
        if (!localRows.length) Alert.alert("Error", "Failed to load chat");
      } finally {
        setLoading(false);
      }
    }
    syncFromApi();

    const savedDraft = getDraft(fId);
    if (savedDraft) setText(savedDraft);

    return () => {
      apiFetch(`/api/messages/${fId}/read`, { method: "POST" }).catch(() => {});
      stopRecordingCleanup();
    };
  }, [fId]);

  // Save draft
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!editingMessage) setDraft(fId, text);
    }, 500);
    return () => clearTimeout(timer);
  }, [text, fId, editingMessage]);

  // Socket listeners
  useEffect(() => {
    if (!socket) return;

    function onNewMessage(payload: any) {
      const msg = payload?.message ?? payload;
      const isRelevant =
        msg.senderId === fId ||
        (msg.senderId === user?.id && (msg.receiverId === fId || !msg.receiverId));
      if (isRelevant) {
        insertMessage(apiMsgToLocal(msg, fId));
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [{ ...msg } as Message, ...prev];
        });
        if (msg.senderId === fId) {
          apiFetch(`/api/messages/${fId}/read`, { method: "POST" }).catch(() => {});
        }
      }
    }

    function onEdited(payload: any) {
      const msg = payload?.message ?? payload;
      markMessageEdited(msg.id, msg.content);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...msg } as Message : m)));
    }

    function onDeleted({ messageId }: { messageId: number }) {
      markMessageDeleted(messageId);
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, isDeleted: true } : m)));
    }

    function onTyping({ userId, isTyping: t }: { userId: number; isTyping: boolean }) {
      if (userId === fId) setIsTyping(t);
    }

    function onStopTyping({ userId }: { userId: number }) {
      if (userId === fId) setIsTyping(false);
    }

    function onReaction({ messageId, reactions: newReactions }: { messageId: number; reactions: ReactionMap }) {
      setReactions((prev) => ({ ...prev, [messageId]: newReactions }));
    }

    socket.on("new_message", onNewMessage);
    socket.on("message_edited", onEdited);
    socket.on("message_deleted", onDeleted);
    socket.on("typing", onTyping);
    socket.on("stop_typing", onStopTyping);
    socket.on("message_reaction", onReaction);

    return () => {
      socket.off("new_message", onNewMessage);
      socket.off("message_edited", onEdited);
      socket.off("message_deleted", onDeleted);
      socket.off("typing", onTyping);
      socket.off("stop_typing", onStopTyping);
      socket.off("message_reaction", onReaction);
    };
  }, [socket, fId, user?.id]);

  async function loadMore() {
    if (loadingMore || !hasMore || messages.length === 0) return;
    setLoadingMore(true);
    try {
      const oldest = messages[messages.length - 1];
      const older = await apiFetch<Message[]>(`/api/messages/${fId}?limit=50&before=${oldest.id}`);
      if (older.length === 0) {
        setHasMore(false);
      } else {
        for (const m of older) insertMessage(apiMsgToLocal(m, fId));
        setMessages((prev) => [...prev, ...older]);
        setHasMore(older.length === 50);
      }
    } finally {
      setLoadingMore(false);
    }
  }

  function handleTextChange(val: string) {
    setText(val);
    if (socket) {
      socket.emit("typing", { toUserId: fId, isTyping: true });
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => {
        socket.emit("stop_typing", { toUserId: fId });
      }, 2000);
    }
  }

  async function sendMessagePayload(body: Record<string, unknown>) {
    const sent = await apiFetch<Message>(`/api/messages/${fId}`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    insertMessage(apiMsgToLocal(sent, fId));
    setMessages((prev) => {
      if (prev.some((m) => m.id === sent.id)) return prev;
      return [{ ...sent } as Message, ...prev];
    });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    return sent;
  }

  async function handleSend() {
    const content = text.trim();
    if (!content || sending) return;

    if (editingMessage) {
      setSending(true);
      setText("");
      setEditingMessage(null);
      try {
        const updated = await apiFetch<Message>(`/api/messages/single/${editingMessage.id}`, {
          method: "PATCH",
          body: JSON.stringify({ content }),
        });
        markMessageEdited(updated.id, updated.content);
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? { ...updated } : m)));
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } catch {
        setText(content);
        Alert.alert("Error", "Failed to edit message");
      } finally {
        setSending(false);
      }
      return;
    }

    setSending(true);
    setText("");
    setDraft(fId, "");
    if (socket) socket.emit("stop_typing", { toUserId: fId });
    const body: Record<string, unknown> = { content, messageType: "text" };
    if (replyingTo) body.replyToMessageId = replyingTo.id;
    setReplyingTo(null);
    try {
      await sendMessagePayload(body);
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
      const body: Record<string, unknown> = { content: emoji, messageType: "text" };
      if (replyingTo) body.replyToMessageId = replyingTo.id;
      setReplyingTo(null);
      await sendMessagePayload(body);
    } catch {
      Alert.alert("Error", "Failed to send sticker");
    }
  }

  async function handleFileUpload(uri: string, name: string, mimeType: string, size: number | undefined, type: "image" | "video" | "audio" | "document") {
    setShowAttachMenu(false);
    try {
      const result = await uploadFile({ uri, name, mimeType, size });
      const body: Record<string, unknown> = {
        content: "",
        messageType: type,
        fileUrl: result.objectPath,
        fileName: result.fileName,
        fileMimeType: result.fileMimeType,
        fileSize: result.fileSize,
      };
      if (replyingTo) body.replyToMessageId = replyingTo.id;
      setReplyingTo(null);
      await sendMessagePayload(body);
    } catch (err: any) {
      Alert.alert("Upload failed", err.message ?? "Could not upload file");
    }
  }

  function showAttachOptions() {
    setShowStickerPanel(false);
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ["Cancel", "📷 Photo / Video", "🎵 Audio", "📄 Document", "📍 Location"],
          cancelButtonIndex: 0,
        },
        (i) => {
          if (i === 1) pickMedia();
          if (i === 2) pickAudio();
          if (i === 3) pickDocument();
          if (i === 4) shareLocation();
        }
      );
    } else {
      setShowAttachMenu(true);
    }
  }

  async function pickMedia() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permission required", "Please allow access to your photo library.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      quality: 0.85,
      allowsEditing: false,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    const isVideo = asset.type === "video";
    const mimeType = asset.mimeType ?? (isVideo ? "video/mp4" : "image/jpeg");
    const name = asset.fileName ?? `media-${Date.now()}.${isVideo ? "mp4" : "jpg"}`;
    await handleFileUpload(asset.uri, name, mimeType, asset.fileSize, isVideo ? "video" : "image");
  }

  async function pickAudio() {
    const result = await DocumentPicker.getDocumentAsync({
      type: "audio/*",
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    await handleFileUpload(asset.uri, asset.name, asset.mimeType ?? "audio/mpeg", asset.size, "audio");
  }

  async function pickDocument() {
    const result = await DocumentPicker.getDocumentAsync({
      type: "*/*",
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    await handleFileUpload(asset.uri, asset.name, asset.mimeType ?? "application/octet-stream", asset.size, "document");
  }

  async function shareLocation() {
    setShowAttachMenu(false);
    setLocationLoading(true);
    setLocationName("My Location");
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission required", "Please allow location access.");
        setLocationLoading(false);
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setLocationData({ lat: loc.coords.latitude, lng: loc.coords.longitude, name: "My Location" });
      setLocationLoading(false);
      setShowLocationModal(true);
    } catch {
      setLocationLoading(false);
      Alert.alert("Error", "Could not get your location.");
    }
  }

  async function confirmSendLocation() {
    if (!locationData) return;
    setShowLocationModal(false);
    try {
      const body: Record<string, unknown> = {
        content: "",
        messageType: "location",
        locationLat: locationData.lat,
        locationLng: locationData.lng,
        locationName: locationName || "My Location",
      };
      if (replyingTo) body.replyToMessageId = replyingTo.id;
      setReplyingTo(null);
      await sendMessagePayload(body);
    } catch {
      Alert.alert("Error", "Failed to send location");
    }
  }

  async function startRecording() {
    try {
      const { status } = await Audio.requestPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission required", "Please allow microphone access.");
        return;
      }
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const recording = new Audio.Recording();
      await recording.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      await recording.startAsync();
      recordingRef.current = recording;
      setIsRecording(true);
      setRecordingDuration(0);
      recordTimerRef.current = setInterval(() => setRecordingDuration((d) => d + 1), 1000);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {
      Alert.alert("Error", "Could not start recording");
    }
  }

  function stopRecordingCleanup() {
    if (recordTimerRef.current) { clearInterval(recordTimerRef.current); recordTimerRef.current = null; }
  }

  async function stopRecording() {
    if (!recordingRef.current) return;
    stopRecordingCleanup();
    setIsRecording(false);
    try {
      await recordingRef.current.stopAndUnloadAsync();
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false });
      const uri = recordingRef.current.getURI();
      recordingRef.current = null;
      if (!uri) return;
      const name = `voice-${Date.now()}.m4a`;
      await handleFileUpload(uri, name, "audio/m4a", undefined, "audio");
    } catch {
      Alert.alert("Error", "Failed to send voice message");
    }
  }

  async function cancelRecording() {
    if (!recordingRef.current) return;
    stopRecordingCleanup();
    setIsRecording(false);
    try {
      await recordingRef.current.stopAndUnloadAsync();
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false });
    } catch {}
    recordingRef.current = null;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  }

  async function handleVoiceTap() {
    if (isRecording) {
      await stopRecording();
    } else {
      await startRecording();
    }
  }

  async function handleReact(message: Message, emoji: string) {
    try {
      const data = await apiFetch<{ reactions: ReactionMap }>(`/api/messages/${message.id}/react`, {
        method: "POST",
        body: JSON.stringify({ emoji }),
      });
      setReactions((prev) => ({ ...prev, [message.id]: data.reactions }));
    } catch {}
  }

  function handleEditMessage(msg: Message) {
    setEditingMessage(msg);
    setReplyingTo(null);
    setText(msg.content);
    setTimeout(() => inputRef.current?.focus(), 100);
  }

  function handleReplyMessage(msg: Message) {
    setReplyingTo(msg);
    setEditingMessage(null);
    setTimeout(() => inputRef.current?.focus(), 100);
  }

  async function handleDeleteMessage(msg: Message) {
    try {
      await apiFetch(`/api/messages/single/${msg.id}?forBoth=true`, { method: "DELETE" });
      markMessageDeleted(msg.id);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, isDeleted: true } : m)));
    } catch {
      Alert.alert("Error", "Failed to delete message");
    }
  }

  function cancelEdit() {
    setEditingMessage(null);
    setText(getDraft(fId));
  }

  const renderItem = useCallback(
    ({ item }: { item: Message }) => {
      const msgReactions = reactions[item.id] ?? item.reactions ?? {};
      return (
        <MessageBubble
          message={{ ...item, reactions: msgReactions }}
          isMine={item.senderId === user?.id}
          myUserId={user?.id}
          onEdit={handleEditMessage}
          onDelete={handleDeleteMessage}
          onReply={handleReplyMessage}
          onReact={handleReact}
        />
      );
    },
    [user?.id, reactions]
  );

  const topPad = Platform.OS === "web" ? 67 : insets.top;

  if (loading && messages.length === 0) {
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
        <Avatar uri={friend?.avatarUrl} name={friend?.displayName} size={38} online={!!isOnline} />
        <View style={styles.headerInfo}>
          <Text style={[styles.headerName, { color: colors.foreground }]} numberOfLines={1}>
            {friend?.displayName}
          </Text>
          <Text style={[styles.headerStatus, { color: isTyping ? colors.primary : isOnline ? "#22c55e" : colors.mutedForeground }]}>
            {isTyping ? "typing..." : isOnline ? "Online" : `@${friend?.username}`}
          </Text>
        </View>
        <TouchableOpacity onPress={() => setShowMoreMenu(true)} style={styles.backBtn}>
          <Feather name="more-vertical" size={22} color={colors.mutedForeground} />
        </TouchableOpacity>
      </View>

      {/* More menu modal */}
      <Modal visible={showMoreMenu} transparent animationType="fade" onRequestClose={() => setShowMoreMenu(false)}>
        <TouchableOpacity style={styles.moreMenuOverlay} activeOpacity={1} onPress={() => setShowMoreMenu(false)}>
          <View style={[styles.moreMenuBox, { backgroundColor: colors.card, borderColor: colors.border, top: topPad + 56 }]}>
            <TouchableOpacity style={styles.moreMenuItem} onPress={handleBlockToggle}>
              <Feather name={isBlocked ? "user-check" : "slash"} size={18} color={isBlocked ? colors.primary : colors.destructive} />
              <Text style={[styles.moreMenuText, { color: isBlocked ? colors.primary : colors.destructive }]}>
                {isBlocked ? `Unblock ${friend?.displayName}` : `Block ${friend?.displayName}`}
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <KeyboardAvoidingView style={styles.flex} behavior="padding" keyboardVerticalOffset={0}>
        <FlatList
          data={messages}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderItem}
          inverted
          contentContainerStyle={styles.messageList}
          onEndReached={loadMore}
          onEndReachedThreshold={0.3}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          scrollEnabled
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={isTyping ? (
            <View style={styles.typingRow}>
              <Text style={[styles.typingText, { color: colors.mutedForeground }]}>typing...</Text>
            </View>
          ) : null}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.primary} style={{ padding: 12 }} /> : null}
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

        {/* Recording bar */}
        {isRecording && (
          <View style={[styles.recordingBar, { backgroundColor: "#fef2f2", borderTopColor: "#fecaca" }]}>
            <View style={styles.recordingDot} />
            <Text style={[styles.recordingText, { color: "#ef4444" }]}>
              Recording {Math.floor(recordingDuration / 60)}:{String(recordingDuration % 60).padStart(2, "0")}
            </Text>
            <TouchableOpacity onPress={cancelRecording} style={[styles.cancelRecBtn, { borderColor: colors.border }]}>
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Edit/Reply bar */}
        {(editingMessage || replyingTo) && (
          <View style={[styles.contextBar, { backgroundColor: colors.muted, borderTopColor: colors.border }]}>
            <View style={styles.contextContent}>
              <Feather name={editingMessage ? "edit-2" : "corner-up-left"} size={14} color={colors.primary} />
              <Text style={[styles.contextLabel, { color: colors.primary }]}>
                {editingMessage ? "Editing message" : `Replying to ${friend?.displayName}`}
              </Text>
            </View>
            <TouchableOpacity onPress={editingMessage ? cancelEdit : () => setReplyingTo(null)}>
              <Feather name="x" size={18} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
        )}

        {/* Sticker panel */}
        {showStickerPanel && (
          <View style={[styles.stickerPanel, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
            {/* Category tabs */}
            <View style={[styles.stickerTabs, { borderBottomColor: colors.border }]}>
              {STICKER_CATEGORIES.map((cat, i) => (
                <TouchableOpacity
                  key={i}
                  onPress={() => setStickerCategory(i)}
                  style={[styles.stickerTab, i === stickerCategory && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
                >
                  <Text style={{ fontSize: 20 }}>{cat.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {/* Grid */}
            <ScrollView horizontal={false} contentContainerStyle={styles.stickerGrid} showsVerticalScrollIndicator={false} style={{ maxHeight: 180 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                {STICKER_CATEGORIES[stickerCategory].stickers.map((emoji, i) => (
                  <TouchableOpacity
                    key={i}
                    onPress={() => handleSendSticker(emoji)}
                    style={styles.stickerItem}
                  >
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
              { icon: "map-pin" as const, label: "Location", color: "#ef4444", action: () => { setShowAttachMenu(false); shareLocation(); } },
            ].map((item) => (
              <TouchableOpacity key={item.label} onPress={item.action} style={styles.attachItem}>
                <View style={[styles.attachIcon, { backgroundColor: item.color + "22" }]}>
                  <Feather name={item.icon} size={20} color={item.color} />
                </View>
                <Text style={[styles.attachLabel, { color: colors.foreground }]}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Input bar */}
        <View style={[styles.inputBar, { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 8), borderTopColor: colors.border, backgroundColor: colors.background }]}>
          {/* Attach button */}
          <TouchableOpacity
            onPress={showAttachOptions}
            disabled={isUploading || isRecording}
            style={[styles.iconBtn, { backgroundColor: colors.muted }]}
          >
            <Feather name="paperclip" size={18} color={colors.mutedForeground} />
          </TouchableOpacity>

          {/* Sticker button */}
          <TouchableOpacity
            onPress={() => { setShowAttachMenu(false); setShowStickerPanel((v) => !v); }}
            disabled={isUploading || isRecording}
            style={[styles.iconBtn, { backgroundColor: showStickerPanel ? colors.primary + "22" : colors.muted }]}
          >
            <Text style={{ fontSize: 18 }}>😊</Text>
          </TouchableOpacity>

          <TextInput
            ref={inputRef}
            style={[styles.textInput, { color: colors.foreground, backgroundColor: colors.muted, borderColor: colors.border }]}
            placeholder={isRecording ? "Recording voice..." : editingMessage ? "Edit message..." : "Message..."}
            placeholderTextColor={colors.mutedForeground}
            value={text}
            onChangeText={handleTextChange}
            multiline
            maxLength={2000}
            editable={!isRecording}
            onFocus={() => { setShowStickerPanel(false); setShowAttachMenu(false); }}
          />

          {/* Voice button */}
          <TouchableOpacity
            onPress={handleVoiceTap}
            disabled={isUploading}
            style={[styles.iconBtn, { backgroundColor: isRecording ? "#ef4444" : colors.muted }]}
          >
            <Feather name={isRecording ? "mic-off" : "mic"} size={18} color={isRecording ? "#fff" : colors.mutedForeground} />
          </TouchableOpacity>

          {/* Send button (shows when there's text) */}
          {text.trim() ? (
            <TouchableOpacity
              style={[styles.sendBtn, { backgroundColor: colors.primary, opacity: sending ? 0.6 : 1 }]}
              onPress={handleSend}
              disabled={sending}
            >
              {sending ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Feather name={editingMessage ? "check" : "send"} size={18} color="#fff" />
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      </KeyboardAvoidingView>

      {/* Location modal */}
      <Modal visible={showLocationModal} transparent animationType="slide" onRequestClose={() => setShowLocationModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.locationModal, { backgroundColor: colors.background }]}>
            <View style={styles.locationModalHeader}>
              <Feather name="map-pin" size={20} color="#ef4444" />
              <Text style={[styles.locationModalTitle, { color: colors.foreground }]}>Share Location</Text>
            </View>
            {locationData && (
              <View style={[styles.coordsBox, { backgroundColor: colors.muted }]}>
                <Text style={[{ fontSize: 13, fontFamily: "Inter_400Regular" }, { color: colors.mutedForeground }]}>
                  {locationData.lat.toFixed(5)}, {locationData.lng.toFixed(5)}
                </Text>
              </View>
            )}
            <TextInput
              style={[styles.locationNameInput, { color: colors.foreground, backgroundColor: colors.muted, borderColor: colors.border }]}
              value={locationName}
              onChangeText={setLocationName}
              placeholder="Location name (optional)"
              placeholderTextColor={colors.mutedForeground}
            />
            <View style={styles.locationBtns}>
              <TouchableOpacity
                style={[styles.locationBtn, { backgroundColor: colors.muted }]}
                onPress={() => setShowLocationModal(false)}
              >
                <Text style={{ color: colors.foreground, fontFamily: "Inter_500Medium" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.locationBtn, { backgroundColor: colors.primary }]}
                onPress={confirmSendLocation}
              >
                <Text style={{ color: "#fff", fontFamily: "Inter_500Medium" }}>Send</Text>
              </TouchableOpacity>
            </View>
          </View>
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
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  backBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  headerInfo: { flex: 1 },
  headerName: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  headerStatus: { fontSize: 12, fontFamily: "Inter_400Regular" },
  messageList: { paddingVertical: 12, gap: 4 },
  typingRow: { paddingHorizontal: 16, paddingVertical: 4 },
  typingText: { fontSize: 13, fontStyle: "italic", fontFamily: "Inter_400Regular" },
  uploadBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  progressTrack: { flex: 1, height: 4, borderRadius: 2, overflow: "hidden" },
  progressFill: { height: 4, borderRadius: 2 },
  recordingBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  recordingDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#ef4444" },
  recordingText: { flex: 1, fontSize: 14, fontFamily: "Inter_500Medium" },
  cancelRecBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  contextBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  contextContent: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6 },
  contextLabel: { fontSize: 13, fontFamily: "Inter_500Medium", flex: 1 },
  stickerPanel: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  stickerTabs: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stickerTab: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
  },
  stickerGrid: {
    padding: 8,
  },
  stickerItem: {
    width: "20%",
    alignItems: "center",
    paddingVertical: 8,
  },
  attachMenu: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 8,
  },
  attachItem: {
    flex: 1,
    alignItems: "center",
    gap: 6,
  },
  attachIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  attachLabel: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  inputBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  textInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: Platform.OS === "ios" ? 10 : 8,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    maxHeight: 120,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  // Location modal
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
    alignItems: "center",
    paddingBottom: 32,
    paddingHorizontal: 16,
  },
  locationModal: {
    width: "100%",
    borderRadius: 20,
    padding: 20,
    gap: 14,
  },
  locationModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  locationModalTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  coordsBox: {
    borderRadius: 10,
    padding: 12,
  },
  locationNameInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  locationBtns: {
    flexDirection: "row",
    gap: 10,
  },
  locationBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  moreMenuOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.2)",
  },
  moreMenuBox: {
    position: "absolute",
    right: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    minWidth: 200,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 8,
    overflow: "hidden",
  },
  moreMenuItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  moreMenuText: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
});
