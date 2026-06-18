import { Feather } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { Audio } from "expo-av";
import { router, useLocalSearchParams } from "expo-router";
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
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
import { MessageActionOverlay } from "@/components/MessageActionOverlay";
import { TypingIndicator } from "@/components/TypingIndicator";
import { useAuth } from "@/contexts/AuthContext";
import { useSocket } from "@/contexts/SocketContext";
import { useCall } from "@/contexts/CallContext";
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

// ── Animated wrapper for each message bubble ────────────────────────────────
const AnimatedBubbleWrapper = React.memo(function AnimatedBubbleWrapper({
  children,
  isNew,
  isMine,
}: {
  children: React.ReactNode;
  isNew: boolean;
  isMine: boolean;
}) {
  const opacity = useRef(new Animated.Value(isNew ? 0 : 1)).current;
  const translateX = useRef(new Animated.Value(isNew ? (isMine ? 40 : -40) : 0)).current;
  const scale = useRef(new Animated.Value(isNew ? 0.88 : 1)).current;

  useEffect(() => {
    if (!isNew) return;
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 230,
        useNativeDriver: true,
        easing: Easing.out(Easing.quad),
      }),
      Animated.spring(translateX, {
        toValue: 0,
        useNativeDriver: true,
        tension: 65,
        friction: 9,
      }),
      Animated.spring(scale, {
        toValue: 1,
        useNativeDriver: true,
        tension: 65,
        friction: 9,
      }),
    ]).start();
  }, []);

  return (
    <Animated.View style={{ opacity, transform: [{ translateX }, { scale }] }}>
      {children}
    </Animated.View>
  );
});

export default function ChatScreen() {
  const { friendId } = useLocalSearchParams<{ friendId: string }>();
  const fId = Number(friendId);
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { socket, onlineUsers } = useSocket();
  const { apiFetch } = useApi();
  const { uploadFile, isUploading, uploadProgress } = useFileUpload();
  const { initiateCall } = useCall();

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
  const [actionMessage, setActionMessage] = useState<Message | null>(null);

  const [showStickerPanel, setShowStickerPanel] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [stickerCategory, setStickerCategory] = useState(0);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [locationData, setLocationData] = useState<{ lat: number; lng: number } | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationName, setLocationName] = useState("My Location");
  const [isBlocked, setIsBlocked] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const recordingRef = useRef<Audio.Recording | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const newMsgIds = useRef(new Set<number>());
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<TextInput>(null);

  const attachAnim = useRef(new Animated.Value(0)).current;
  const sendBtnScale = useRef(new Animated.Value(0)).current;

  const isOnline = onlineUsers.has(fId) || friend?.isOnline;

  // Animate send button
  useEffect(() => {
    Animated.spring(sendBtnScale, {
      toValue: text.trim() ? 1 : 0,
      useNativeDriver: true,
      tension: 80,
      friction: 7,
    }).start();
  }, [text]);

  // Animate attach menu
  useEffect(() => {
    Animated.timing(attachAnim, {
      toValue: showAttachMenu ? 1 : 0,
      duration: 200,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [showAttachMenu]);

  useEffect(() => {
    apiFetch<{ id: number; blockedUser: { id: number } }[]>("/api/friends/blocks")
      .then((blocks) => setIsBlocked(blocks.some((b) => b.blockedUser.id === fId)))
      .catch(() => {});
  }, [fId]);

  useEffect(() => {
    const localRows = getMessages(fId, 50);
    if (localRows.length > 0) {
      setMessages(localRows.map((r) => ({
        id: r.id,
        senderId: r.senderId,
        content: r.content,
        isEdited: r.isEdited,
        isDeleted: r.isDeleted,
        messageType: "text",
        status: r.status as "sent" | "delivered" | "read",
        createdAt: r.createdAt,
      })));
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

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!editingMessage) setDraft(fId, text);
    }, 500);
    return () => clearTimeout(timer);
  }, [text, fId, editingMessage]);

  useEffect(() => {
    if (!socket) return;

    function onNewMessage(payload: any) {
      const msg = payload?.message ?? payload;
      const isRelevant =
        msg.senderId === fId ||
        (msg.senderId === user?.id && (msg.receiverId === fId || !msg.receiverId));
      if (isRelevant) {
        insertMessage(apiMsgToLocal(msg, fId));
        newMsgIds.current.add(msg.id);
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

    function onReaction({ messageId, reactions: r }: { messageId: number; reactions: ReactionMap }) {
      setReactions((prev) => ({ ...prev, [messageId]: r }));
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
    newMsgIds.current.add(sent.id);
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

  async function handleFileUpload(
    uri: string,
    name: string,
    mimeType: string,
    size: number | undefined,
    type: "image" | "video" | "audio" | "document"
  ) {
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

  async function pickMedia() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") { Alert.alert("Permission required", "Please allow access to your photo library."); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], quality: 0.85 });
    if (result.canceled) return;
    const asset = result.assets[0];
    const isVideo = asset.type === "video";
    await handleFileUpload(asset.uri, asset.fileName ?? `media-${Date.now()}`, asset.mimeType ?? (isVideo ? "video/mp4" : "image/jpeg"), asset.fileSize, isVideo ? "video" : "image");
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

  async function shareLocation() {
    setShowAttachMenu(false);
    setLocationLoading(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") { Alert.alert("Permission required", "Please allow location access."); setLocationLoading(false); return; }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setLocationData({ lat: loc.coords.latitude, lng: loc.coords.longitude });
      setLocationName("My Location");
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
    } catch { Alert.alert("Error", "Failed to send location"); }
  }

  function stopRecordingCleanup() {
    if (recordTimerRef.current) { clearInterval(recordTimerRef.current); recordTimerRef.current = null; }
  }

  async function startRecording() {
    try {
      const { status } = await Audio.requestPermissionsAsync();
      if (status !== "granted") { Alert.alert("Permission required", "Please allow microphone access."); return; }
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const recording = new Audio.Recording();
      await recording.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      await recording.startAsync();
      recordingRef.current = recording;
      setIsRecording(true);
      setRecordingDuration(0);
      recordTimerRef.current = setInterval(() => setRecordingDuration((d) => d + 1), 1000);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch { Alert.alert("Error", "Could not start recording"); }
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
      await handleFileUpload(uri, `voice-${Date.now()}.m4a`, "audio/m4a", undefined, "audio");
    } catch { Alert.alert("Error", "Failed to send voice message"); }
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
    } catch { Alert.alert("Error", "Failed to delete message"); }
  }

  async function handleCopyMessage(msg: Message) {
    if (msg.content) {
      try { await Clipboard.setStringAsync(msg.content); } catch {}
    }
  }

  const renderItem = useCallback(
    ({ item }: { item: Message }) => {
      const isMine = item.senderId === user?.id;
      const isNew = newMsgIds.current.has(item.id);
      if (isNew) newMsgIds.current.delete(item.id);
      const msgReactions = reactions[item.id] ?? item.reactions ?? {};
      return (
        <AnimatedBubbleWrapper isNew={isNew} isMine={isMine}>
          <MessageBubble
            message={{ ...item, reactions: msgReactions }}
            isMine={isMine}
            myUserId={user?.id}
            onEdit={handleEditMessage}
            onDelete={handleDeleteMessage}
            onReply={handleReplyMessage}
            onReact={handleReact}
            onLongPress={() => setActionMessage({ ...item, reactions: msgReactions })}
          />
        </AnimatedBubbleWrapper>
      );
    },
    [user?.id, reactions]
  );

  const topPad = Platform.OS === "web" ? 67 : insets.top;

  const attachTranslateY = attachAnim.interpolate({ inputRange: [0, 1], outputRange: [80, 0] });

  if (loading && messages.length === 0) {
    return (
      <View style={[styles.container, styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>

      {/* ── Header ────────────────────────────────────────────────────────── */}
      <View style={[styles.header, { paddingTop: topPad + 8, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.circleBtn} activeOpacity={0.7}>
          <Feather name="arrow-left" size={22} color={colors.primary} />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Avatar uri={friend?.avatarUrl} name={friend?.displayName} size={36} online={!!isOnline} />
          <View style={styles.headerInfo}>
            <Text style={[styles.headerName, { color: colors.foreground }]} numberOfLines={1}>
              {friend?.displayName ?? "…"}
            </Text>
            <Text
              style={[
                styles.headerStatus,
                { color: isTyping ? colors.primary : isOnline ? "#22c55e" : colors.mutedForeground },
              ]}
            >
              {isTyping ? "typing…" : isOnline ? "Online" : `@${friend?.username ?? ""}`}
            </Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity
            style={[styles.circleBtn, { backgroundColor: colors.muted }]}
            activeOpacity={0.7}
            onPress={() => friend && initiateCall(friend.id, friend.displayName, friend.avatarUrl, "audio")}
          >
            <Feather name="phone" size={18} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.circleBtn, { backgroundColor: colors.muted }]}
            activeOpacity={0.7}
            onPress={() => friend && initiateCall(friend.id, friend.displayName, friend.avatarUrl, "video")}
          >
            <Feather name="video" size={18} color={colors.primary} />
          </TouchableOpacity>
        </View>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior="padding" keyboardVerticalOffset={0}>

        {/* ── Messages ──────────────────────────────────────────────────── */}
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
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            isTyping ? (
              <View style={{ paddingHorizontal: 4, paddingBottom: 4 }}>
                <TypingIndicator />
              </View>
            ) : null
          }
          ListFooterComponent={
            loadingMore ? <ActivityIndicator color={colors.primary} style={{ padding: 12 }} /> : null
          }
        />

        {/* ── Upload bar ────────────────────────────────────────────────── */}
        {isUploading && (
          <View style={[styles.statusBar, { backgroundColor: colors.muted, borderTopColor: colors.border }]}>
            <ActivityIndicator color={colors.primary} size="small" />
            <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
              <View style={[styles.progressFill, { width: `${uploadProgress}%` as any, backgroundColor: colors.primary }]} />
            </View>
            <Text style={{ fontSize: 12, color: colors.mutedForeground, minWidth: 32 }}>{uploadProgress}%</Text>
          </View>
        )}

        {/* ── Recording bar ─────────────────────────────────────────────── */}
        {isRecording && (
          <View style={[styles.statusBar, { backgroundColor: "#fef2f2", borderTopColor: "#fecaca" }]}>
            <View style={styles.recDot} />
            <Text style={[styles.recText, { color: "#ef4444" }]}>
              {Math.floor(recordingDuration / 60)}:{String(recordingDuration % 60).padStart(2, "0")}
            </Text>
            <TouchableOpacity onPress={cancelRecording} style={[styles.cancelRecBtn, { borderColor: "#fecaca" }]}>
              <Text style={{ fontSize: 12, color: "#ef4444" }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Edit / Reply bar ──────────────────────────────────────────── */}
        {(editingMessage || replyingTo) && (
          <View style={[styles.contextBar, { backgroundColor: colors.muted, borderLeftColor: colors.primary }]}>
            <Feather name={editingMessage ? "edit-2" : "corner-up-left"} size={14} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.contextLabel, { color: colors.primary }]}>
                {editingMessage ? "Editing" : `Replying to ${friend?.displayName ?? "…"}`}
              </Text>
              <Text style={[styles.contextPreview, { color: colors.mutedForeground }]} numberOfLines={1}>
                {(editingMessage ?? replyingTo)?.content || "Attachment"}
              </Text>
            </View>
            <TouchableOpacity onPress={() => {
              if (editingMessage) { setEditingMessage(null); setText(getDraft(fId)); }
              else setReplyingTo(null);
            }}>
              <Feather name="x" size={18} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
        )}

        {/* ── Sticker panel ─────────────────────────────────────────────── */}
        {showStickerPanel && (
          <View style={[styles.stickerPanel, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
            <View style={[styles.stickerTabs, { borderBottomColor: colors.border }]}>
              {STICKER_CATEGORIES.map((cat, i) => (
                <TouchableOpacity
                  key={i}
                  onPress={() => setStickerCategory(i)}
                  style={[styles.stickerTab, i === stickerCategory && { borderBottomColor: colors.primary, borderBottomWidth: 2.5 }]}
                >
                  <Text style={{ fontSize: 22 }}>{cat.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <ScrollView contentContainerStyle={styles.stickerGrid} showsVerticalScrollIndicator={false} style={{ maxHeight: 190 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                {STICKER_CATEGORIES[stickerCategory].stickers.map((emoji, i) => (
                  <TouchableOpacity key={i} onPress={() => handleSendSticker(emoji)} style={styles.stickerItem} activeOpacity={0.7}>
                    <Text style={{ fontSize: 30 }}>{emoji}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        {/* ── Attach menu (animated) ────────────────────────────────────── */}
        {showAttachMenu && (
          <Animated.View
            style={[
              styles.attachMenu,
              { backgroundColor: colors.background, borderTopColor: colors.border },
              { opacity: attachAnim, transform: [{ translateY: attachTranslateY }] },
            ]}
          >
            {[
              { icon: "image" as const, label: "Photo / Video", color: "#3b82f6", action: () => { setShowAttachMenu(false); pickMedia(); } },
              { icon: "music" as const, label: "Audio", color: "#10b981", action: () => { setShowAttachMenu(false); pickAudio(); } },
              { icon: "file-text" as const, label: "Document", color: "#f59e0b", action: () => { setShowAttachMenu(false); pickDocument(); } },
              { icon: "map-pin" as const, label: "Location", color: "#ef4444", action: () => shareLocation() },
            ].map((item) => (
              <TouchableOpacity key={item.label} onPress={item.action} style={styles.attachItem} activeOpacity={0.75}>
                <View style={[styles.attachIconWrap, { backgroundColor: item.color + "18" }]}>
                  <Feather name={item.icon} size={22} color={item.color} />
                </View>
                <Text style={[styles.attachLabel, { color: colors.foreground }]}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </Animated.View>
        )}

        {/* ── Input bar ─────────────────────────────────────────────────── */}
        <View
          style={[
            styles.inputBar,
            {
              paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 8),
              borderTopColor: colors.border,
              backgroundColor: colors.background,
            },
          ]}
        >
          <TouchableOpacity
            onPress={() => { setShowStickerPanel(false); setShowAttachMenu((v) => !v); }}
            disabled={isUploading || isRecording}
            style={[styles.circleBtn, { backgroundColor: showAttachMenu ? colors.primary + "22" : colors.muted }]}
            activeOpacity={0.7}
          >
            <Feather name={showAttachMenu ? "x" : "paperclip"} size={18} color={colors.mutedForeground} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => { setShowAttachMenu(false); setShowStickerPanel((v) => !v); }}
            disabled={isUploading || isRecording}
            style={[styles.circleBtn, { backgroundColor: showStickerPanel ? colors.primary + "22" : colors.muted }]}
            activeOpacity={0.7}
          >
            <Text style={{ fontSize: 18 }}>😊</Text>
          </TouchableOpacity>

          <TextInput
            ref={inputRef}
            style={[
              styles.textInput,
              { color: colors.foreground, backgroundColor: colors.muted, borderColor: colors.border },
            ]}
            placeholder={isRecording ? "Recording…" : editingMessage ? "Edit message…" : "Message…"}
            placeholderTextColor={colors.mutedForeground}
            value={text}
            onChangeText={handleTextChange}
            multiline
            maxLength={2000}
            editable={!isRecording}
            onFocus={() => { setShowStickerPanel(false); setShowAttachMenu(false); }}
          />

          {!text.trim() && (
            <TouchableOpacity
              onPress={isRecording ? stopRecording : startRecording}
              disabled={isUploading}
              style={[styles.circleBtn, { backgroundColor: isRecording ? "#ef4444" : colors.muted }]}
              activeOpacity={0.7}
            >
              <Feather name={isRecording ? "mic-off" : "mic"} size={18} color={isRecording ? "#fff" : colors.mutedForeground} />
            </TouchableOpacity>
          )}

          <Animated.View style={{ transform: [{ scale: sendBtnScale }] }}>
            <TouchableOpacity
              style={[styles.sendBtn, { backgroundColor: colors.primary, opacity: sending ? 0.7 : 1 }]}
              onPress={handleSend}
              disabled={sending || !text.trim()}
              activeOpacity={0.8}
            >
              {sending
                ? <ActivityIndicator color="#fff" size="small" />
                : <Feather name={editingMessage ? "check" : "send"} size={17} color="#fff" />
              }
            </TouchableOpacity>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>

      {/* ── Location modal ────────────────────────────────────────────────── */}
      <Modal visible={showLocationModal} transparent animationType="slide" onRequestClose={() => setShowLocationModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.locationModal, { backgroundColor: colors.background }]}>
            <View style={styles.locationHeader}>
              <Feather name="map-pin" size={20} color="#ef4444" />
              <Text style={[styles.locationTitle, { color: colors.foreground }]}>Share Location</Text>
            </View>
            {locationData && (
              <View style={[styles.coordsBox, { backgroundColor: colors.muted }]}>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                  {locationData.lat.toFixed(5)}, {locationData.lng.toFixed(5)}
                </Text>
              </View>
            )}
            <TextInput
              style={[styles.locationInput, { color: colors.foreground, backgroundColor: colors.muted, borderColor: colors.border }]}
              value={locationName}
              onChangeText={setLocationName}
              placeholder="Location name"
              placeholderTextColor={colors.mutedForeground}
            />
            <View style={styles.locationBtns}>
              <TouchableOpacity style={[styles.locationBtn, { backgroundColor: colors.muted }]} onPress={() => setShowLocationModal(false)}>
                <Text style={{ color: colors.foreground, fontFamily: "Inter_500Medium" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.locationBtn, { backgroundColor: colors.primary }]} onPress={confirmSendLocation}>
                <Text style={{ color: "#fff", fontFamily: "Inter_500Medium" }}>Send</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Message action overlay ─────────────────────────────────────────── */}
      <MessageActionOverlay
        message={actionMessage}
        isMine={actionMessage?.senderId === user?.id}
        onClose={() => setActionMessage(null)}
        onReact={(emoji) => { if (actionMessage) handleReact(actionMessage, emoji); setActionMessage(null); }}
        onReply={() => { if (actionMessage) handleReplyMessage(actionMessage); setActionMessage(null); }}
        onEdit={
          actionMessage?.senderId === user?.id && actionMessage?.messageType === "text"
            ? () => { if (actionMessage) { handleEditMessage(actionMessage); setActionMessage(null); } }
            : undefined
        }
        onDelete={
          actionMessage?.senderId === user?.id
            ? () => { if (actionMessage) { handleDeleteMessage(actionMessage); setActionMessage(null); } }
            : undefined
        }
        onCopy={() => { if (actionMessage) { handleCopyMessage(actionMessage); setActionMessage(null); } }}
      />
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
    paddingHorizontal: 8,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  headerCenter: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  headerInfo: { flex: 1 },
  headerName: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  headerStatus: { fontSize: 12, fontFamily: "Inter_400Regular" },
  headerActions: { flexDirection: "row", gap: 4 },

  messageList: { paddingVertical: 12, gap: 2 },

  statusBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  progressTrack: { flex: 1, height: 4, borderRadius: 2, overflow: "hidden" },
  progressFill: { height: 4, borderRadius: 2 },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#ef4444" },
  recText: { flex: 1, fontSize: 14, fontFamily: "Inter_500Medium" },
  cancelRecBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },

  contextBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
    gap: 10,
    backgroundColor: "transparent",
  },
  contextLabel: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  contextPreview: { fontSize: 13, fontFamily: "Inter_400Regular" },

  stickerPanel: { borderTopWidth: StyleSheet.hairlineWidth },
  stickerTabs: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth },
  stickerTab: { flex: 1, alignItems: "center", paddingVertical: 10 },
  stickerGrid: { padding: 8 },
  stickerItem: { width: "20%", alignItems: "center", paddingVertical: 8 },

  attachMenu: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 14,
    gap: 8,
  },
  attachItem: { flex: 1, alignItems: "center", gap: 6 },
  attachIconWrap: { width: 52, height: 52, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  attachLabel: { fontSize: 11, fontFamily: "Inter_400Regular", textAlign: "center" },

  inputBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  circleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  textInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingVertical: Platform.OS === "ios" ? 10 : 8,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    maxHeight: 130,
    minHeight: 40,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
    paddingBottom: 32,
    paddingHorizontal: 16,
  },
  locationModal: { borderRadius: 24, padding: 22, gap: 14 },
  locationHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  locationTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  coordsBox: { borderRadius: 12, padding: 12 },
  locationInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  locationBtns: { flexDirection: "row", gap: 10 },
  locationBtn: { flex: 1, paddingVertical: 13, borderRadius: 14, alignItems: "center" },
});
