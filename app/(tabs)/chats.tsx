import { Feather } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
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
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ConversationItem,
  ConversationSummary,
} from "@/components/ConversationItem";
import { Avatar } from "@/components/Avatar";
import { useAuth } from "@/contexts/AuthContext";
import { useSocket } from "@/contexts/SocketContext";
import { useApi } from "@/hooks/useApi";
import { useColors } from "@/hooks/useColors";
import { upsertConversation } from "@/lib/localDb";

interface Group {
  id: number;
  name: string;
  description: string | null;
  avatarUrl: string | null;
  memberCount: number;
  lastMessage: string | null;
  lastMessageAt: string | null;
  createdAt: string;
}

interface Friend {
  id: number;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  isOnline: boolean;
}

interface FriendEntry {
  id: number;
  user: Friend;
}

function CreateGroupModal({ visible, onClose, onCreated }: {
  visible: boolean;
  onClose: () => void;
  onCreated: (group: { id: number; name: string }) => void;
}) {
  const colors = useColors();
  const { apiFetch } = useApi();
  const [name, setName] = useState("");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [creating, setCreating] = useState(false);

  const { data: friendsData = [], isLoading: loadingFriends } = useQuery<FriendEntry[]>({
    queryKey: ["friends"],
    queryFn: () => apiFetch("/api/friends"),
    enabled: visible,
  });

  function toggleFriend(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleCreate() {
    if (!name.trim()) return;
    if (selectedIds.length === 0) return;
    setCreating(true);
    try {
      const data = await apiFetch<{ id: number; name: string }>("/api/groups", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), memberIds: selectedIds }),
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onCreated(data);
      setName("");
      setSelectedIds([]);
    } catch (err: any) {
      // Alert already shown by apiFetch error
    } finally {
      setCreating(false);
    }
  }

  function handleClose() {
    setName("");
    setSelectedIds([]);
    onClose();
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleClose}>
      <View style={[modalStyles.container, { backgroundColor: colors.background }]}>
        {/* Header */}
        <View style={[modalStyles.header, { borderBottomColor: colors.border }]}>
          <TouchableOpacity onPress={handleClose} style={modalStyles.closeBtn}>
            <Feather name="x" size={22} color={colors.foreground} />
          </TouchableOpacity>
          <Text style={[modalStyles.title, { color: colors.foreground }]}>New Group</Text>
          <TouchableOpacity
            onPress={handleCreate}
            disabled={!name.trim() || selectedIds.length === 0 || creating}
            style={[modalStyles.createBtn, { opacity: !name.trim() || selectedIds.length === 0 || creating ? 0.4 : 1 }]}
          >
            {creating ? (
              <ActivityIndicator color={colors.primary} size="small" />
            ) : (
              <Text style={[modalStyles.createBtnText, { color: colors.primary }]}>Create</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Group name input */}
        <View style={[modalStyles.nameSection, { borderBottomColor: colors.border }]}>
          <View style={[modalStyles.groupIconWrap, { backgroundColor: colors.primary + "22" }]}>
            <Feather name="users" size={24} color={colors.primary} />
          </View>
          <TextInput
            style={[modalStyles.nameInput, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.muted }]}
            value={name}
            onChangeText={setName}
            placeholder="Group name..."
            placeholderTextColor={colors.mutedForeground}
            maxLength={100}
            autoFocus
          />
        </View>

        {/* Selected count */}
        {selectedIds.length > 0 && (
          <View style={[modalStyles.selectedBar, { backgroundColor: colors.primary + "11" }]}>
            <Text style={[modalStyles.selectedText, { color: colors.primary }]}>
              {selectedIds.length} member{selectedIds.length > 1 ? "s" : ""} selected
            </Text>
          </View>
        )}

        {/* Friend list */}
        <View style={[modalStyles.sectionHeader, { borderBottomColor: colors.border }]}>
          <Text style={[modalStyles.sectionTitle, { color: colors.mutedForeground }]}>ADD MEMBERS</Text>
        </View>

        {loadingFriends ? (
          <View style={modalStyles.center}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : friendsData.length === 0 ? (
          <View style={modalStyles.center}>
            <Text style={[{ fontSize: 14, fontFamily: "Inter_400Regular" }, { color: colors.mutedForeground }]}>
              No friends to add yet
            </Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ paddingVertical: 8 }}>
            {friendsData.map((entry) => {
              const f = entry.user;
              const selected = selectedIds.includes(f.id);
              return (
                <TouchableOpacity
                  key={f.id}
                  onPress={() => toggleFriend(f.id)}
                  style={[
                    modalStyles.friendRow,
                    { borderBottomColor: colors.border },
                    selected && { backgroundColor: colors.primary + "0d" },
                  ]}
                  activeOpacity={0.7}
                >
                  <Avatar uri={f.avatarUrl} name={f.displayName} size={44} online={f.isOnline} />
                  <View style={modalStyles.friendInfo}>
                    <Text style={[modalStyles.friendName, { color: colors.foreground }]}>{f.displayName}</Text>
                    <Text style={[modalStyles.friendUsername, { color: colors.mutedForeground }]}>@{f.username}</Text>
                  </View>
                  <View style={[
                    modalStyles.checkbox,
                    { borderColor: selected ? colors.primary : colors.border },
                    selected && { backgroundColor: colors.primary },
                  ]}>
                    {selected && <Feather name="check" size={12} color="#fff" />}
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const modalStyles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closeBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  createBtn: { paddingHorizontal: 4, minWidth: 60, alignItems: "flex-end" },
  createBtnText: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  nameSection: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  groupIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  nameInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
    fontFamily: "Inter_400Regular",
  },
  selectedBar: {
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  selectedText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  sectionHeader: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionTitle: { fontSize: 12, fontFamily: "Inter_600SemiBold", letterSpacing: 0.5 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 },
  friendRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  friendInfo: { flex: 1 },
  friendName: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  friendUsername: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 1 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
});

export default function ChatsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { socket } = useSocket();
  const { apiFetch } = useApi();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [showCreateGroup, setShowCreateGroup] = useState(false);

  interface ApiConversation {
    friendId: number;
    user: { id: number; displayName: string; username: string; avatarUrl: string | null; isOnline: boolean };
    lastMessage: string | null;
    lastMessageAt: string | null;
    lastMessageSenderId: number | null;
    unreadCount: number;
  }

  const { data: conversations = [], isLoading: loadingConvs } = useQuery<ConversationSummary[]>({
    queryKey: ["conversations"],
    queryFn: async () => {
      const raw = await apiFetch<ApiConversation[]>("/api/conversations");
      const data: ConversationSummary[] = raw.map((c) => ({
        friendId: c.friendId,
        friend: c.user,
        lastMessage: c.lastMessage != null
          ? { content: c.lastMessage, createdAt: c.lastMessageAt!, senderId: c.lastMessageSenderId! }
          : null,
        unreadCount: c.unreadCount,
      }));
      for (const c of data) {
        upsertConversation({
          friendId: c.friendId,
          friendDisplayName: c.friend.displayName,
          friendUsername: c.friend.username,
          friendAvatarUrl: c.friend.avatarUrl,
          lastMessageContent: c.lastMessage?.content ?? null,
          lastMessageSenderId: c.lastMessage?.senderId ?? null,
          lastMessageAt: c.lastMessage?.createdAt ?? null,
          unreadCount: c.unreadCount,
        });
      }
      return data;
    },
    enabled: !!user,
    refetchInterval: 30000,
  });

  const { data: groups = [], isLoading: loadingGroups } = useQuery<Group[]>({
    queryKey: ["groups"],
    queryFn: () => apiFetch("/api/groups"),
    enabled: !!user,
    refetchInterval: 60000,
  });

  useEffect(() => {
    if (!socket) return;
    const invalidate = () => {
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      queryClient.invalidateQueries({ queryKey: ["groups"] });
    };
    socket.on("new_message", invalidate);
    socket.on("new_group_message", invalidate);
    socket.on("message_read", invalidate);
    return () => {
      socket.off("new_message", invalidate);
      socket.off("new_group_message", invalidate);
      socket.off("message_read", invalidate);
    };
  }, [socket, queryClient]);

  const q = search.toLowerCase();

  const filteredConvs = useMemo(
    () => conversations.filter(
      (c) => c.friend.displayName.toLowerCase().includes(q) || c.friend.username.toLowerCase().includes(q)
    ),
    [conversations, q]
  );

  const filteredGroups = useMemo(
    () => groups.filter((g) => g.name.toLowerCase().includes(q)),
    [groups, q]
  );

  const isLoading = loadingConvs || loadingGroups;
  const isEmpty = filteredConvs.length === 0 && filteredGroups.length === 0;
  const topPad = Platform.OS === "web" ? 67 : insets.top;

  function timeAgo(dateStr: string) {
    const date = new Date(dateStr);
    const diff = Date.now() - date.getTime();
    const m = Math.floor(diff / 60000);
    const h = Math.floor(diff / 3600000);
    const d = Math.floor(diff / 86400000);
    if (m < 1) return "now";
    if (m < 60) return `${m}m`;
    if (h < 24) return `${h}h`;
    if (d < 7) return `${d}d`;
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: topPad + 12, backgroundColor: colors.background }]}>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Messages</Text>
        <View style={styles.headerBtns}>
          {/* Create group button */}
          <TouchableOpacity
            onPress={() => setShowCreateGroup(true)}
            style={[styles.iconBtn, { backgroundColor: colors.muted }]}
          >
            <Feather name="users" size={19} color={colors.primary} />
          </TouchableOpacity>
          {/* Add friend button */}
          <TouchableOpacity
            onPress={() => router.push("/friends")}
            style={[styles.iconBtn, { backgroundColor: colors.muted }]}
          >
            <Feather name="user-plus" size={19} color={colors.primary} />
          </TouchableOpacity>
        </View>
      </View>

      <View style={[styles.searchWrap, { backgroundColor: colors.muted, borderColor: colors.border }]}>
        <Feather name="search" size={16} color={colors.mutedForeground} />
        <TextInput
          style={[styles.searchInput, { color: colors.foreground }]}
          placeholder="Search messages..."
          placeholderTextColor={colors.mutedForeground}
          value={search}
          onChangeText={setSearch}
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => setSearch("")}>
            <Feather name="x" size={16} color={colors.mutedForeground} />
          </TouchableOpacity>
        )}
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      ) : isEmpty ? (
        <View style={styles.center}>
          <Feather name="message-circle" size={52} color={colors.border} />
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
            {search ? "No results" : "No conversations yet"}
          </Text>
          <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
            {search ? "Try a different search" : "Add friends or create a group to get started"}
          </Text>
          {!search && (
            <View style={styles.emptyBtns}>
              <TouchableOpacity
                style={[styles.emptyBtn, { backgroundColor: colors.primary }]}
                onPress={() => router.push("/friends")}
              >
                <Text style={styles.emptyBtnText}>Add Friends</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.emptyBtn, { backgroundColor: colors.muted }]}
                onPress={() => setShowCreateGroup(true)}
              >
                <Text style={[styles.emptyBtnText, { color: colors.foreground }]}>New Group</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      ) : (
        <FlatList
          data={[
            ...filteredConvs.map((c) => ({ type: "dm" as const, data: c })),
            ...filteredGroups.map((g) => ({ type: "group" as const, data: g })),
          ]}
          keyExtractor={(item) =>
            item.type === "dm"
              ? `dm-${(item.data as ConversationSummary).friendId}`
              : `group-${(item.data as Group).id}`
          }
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 0) }]}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            if (item.type === "dm") {
              const conv = item.data as ConversationSummary;
              return (
                <ConversationItem
                  conversation={conv}
                  currentUserId={user!.id}
                  onPress={() => router.push(`/chat/${conv.friendId}`)}
                />
              );
            }
            const g = item.data as Group;
            return (
              <TouchableOpacity
                style={[styles.groupRow, { borderBottomColor: colors.border }]}
                onPress={() => router.push(`/group/${g.id}`)}
                activeOpacity={0.7}
              >
                <View style={[styles.groupAvatar, { backgroundColor: colors.primary }]}>
                  <Feather name="users" size={22} color="#fff" />
                </View>
                <View style={styles.groupContent}>
                  <View style={styles.groupTopRow}>
                    <Text style={[styles.groupName, { color: colors.foreground, fontFamily: "Inter_500Medium" }]} numberOfLines={1}>
                      {g.name}
                    </Text>
                    {g.lastMessageAt && (
                      <Text style={[styles.groupTime, { color: colors.mutedForeground, fontFamily: "Inter_400Regular" }]}>
                        {timeAgo(g.lastMessageAt)}
                      </Text>
                    )}
                  </View>
                  <Text style={[styles.groupPreview, { color: colors.mutedForeground, fontFamily: "Inter_400Regular" }]} numberOfLines={1}>
                    {g.lastMessage ?? `${g.memberCount} members`}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}

      <CreateGroupModal
        visible={showCreateGroup}
        onClose={() => setShowCreateGroup(false)}
        onCreated={(group) => {
          setShowCreateGroup(false);
          queryClient.invalidateQueries({ queryKey: ["groups"] });
          router.push(`/group/${group.id}`);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  headerTitle: { fontSize: 28, fontFamily: "Inter_700Bold" },
  headerBtns: { flexDirection: "row", gap: 8 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 44,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 15, fontFamily: "Inter_400Regular" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  emptyTitle: { fontSize: 18, fontFamily: "Inter_600SemiBold" },
  emptyText: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", paddingHorizontal: 32 },
  emptyBtns: { flexDirection: "row", gap: 10, marginTop: 8 },
  emptyBtn: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12 },
  emptyBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" },
  list: { paddingTop: 4 },
  groupRow: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth, gap: 12,
  },
  groupAvatar: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  groupContent: { flex: 1, gap: 4 },
  groupTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  groupName: { fontSize: 16, flex: 1 },
  groupTime: { fontSize: 12 },
  groupPreview: { fontSize: 14 },
});
