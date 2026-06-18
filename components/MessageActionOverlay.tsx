import React, { useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { Message } from "@/components/MessageBubble";

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥", "🎉", "😍"];

interface Props {
  message: Message | null;
  isMine: boolean;
  onClose: () => void;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onCopy?: () => void;
}

export function MessageActionOverlay({
  message,
  isMine,
  onClose,
  onReact,
  onReply,
  onEdit,
  onDelete,
  onCopy,
}: Props) {
  const colors = useColors();
  const slideY = useRef(new Animated.Value(300)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (message) {
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
        Animated.timing(slideY, {
          toValue: 0,
          duration: 260,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      slideY.setValue(300);
      opacity.setValue(0);
    }
  }, [message]);

  function close() {
    Animated.parallel([
      Animated.timing(opacity, { toValue: 0, duration: 150, useNativeDriver: true }),
      Animated.timing(slideY, { toValue: 300, duration: 180, useNativeDriver: true }),
    ]).start(() => onClose());
  }

  if (!message) return null;

  const actions = [
    { icon: "corner-up-left" as const, label: "Reply", color: colors.primary, onPress: () => { close(); onReply(); } },
    ...(onCopy ? [{ icon: "copy" as const, label: "Copy", color: colors.foreground, onPress: () => { close(); onCopy(); } }] : []),
    ...(isMine && message.messageType === "text" && onEdit
      ? [{ icon: "edit-2" as const, label: "Edit", color: colors.foreground, onPress: () => { close(); onEdit!(); } }]
      : []),
    ...(isMine && onDelete
      ? [{ icon: "trash-2" as const, label: "Delete", color: colors.destructive, onPress: () => { close(); onDelete!(); } }]
      : []),
  ];

  return (
    <Modal visible={!!message} transparent animationType="none" onRequestClose={close}>
      <Animated.View style={[styles.backdrop, { opacity }]}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={close} />
        <Animated.View
          style={[
            styles.sheet,
            { backgroundColor: colors.card, borderColor: colors.border, transform: [{ translateY: slideY }] },
          ]}
        >
          {/* Drag handle */}
          <View style={[styles.handle, { backgroundColor: colors.border }]} />

          {/* Message preview */}
          <View style={[styles.previewBubble, { backgroundColor: isMine ? colors.bubble : colors.bubbleReceived }]}>
            <Text
              style={{ color: isMine ? "#fff" : colors.foreground, fontSize: 14, lineHeight: 20 }}
              numberOfLines={3}
            >
              {message.isDeleted ? "🚫 Message deleted" : message.content || message.fileName || "Attachment"}
            </Text>
          </View>

          {/* Reaction row */}
          <View style={styles.emojiRow}>
            {QUICK_REACTIONS.map((emoji) => {
              const reacted = message.reactions?.[emoji]?.userIds?.some(() => true);
              return (
                <TouchableOpacity
                  key={emoji}
                  onPress={() => { close(); onReact(emoji); }}
                  style={[
                    styles.emojiBtn,
                    { backgroundColor: reacted ? colors.primary + "22" : colors.muted },
                  ]}
                  activeOpacity={0.7}
                >
                  <Text style={{ fontSize: 24 }}>{emoji}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Divider */}
          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          {/* Action buttons */}
          {actions.map((action) => (
            <TouchableOpacity
              key={action.label}
              style={styles.actionRow}
              onPress={action.onPress}
              activeOpacity={0.7}
            >
              <View style={[styles.actionIcon, { backgroundColor: action.color + "18" }]}>
                <Feather name={action.icon} size={18} color={action.color} />
              </View>
              <Text style={[styles.actionLabel, { color: action.color }]}>{action.label}</Text>
            </TouchableOpacity>
          ))}

          {/* Bottom padding for safe area */}
          <View style={{ height: Platform.OS === "ios" ? 20 : 8 }} />
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 0,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 16,
  },
  previewBubble: {
    borderRadius: 14,
    padding: 12,
    marginBottom: 16,
    maxWidth: "90%",
    alignSelf: "center",
  },
  emojiRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    marginBottom: 16,
  },
  emojiBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginBottom: 8,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 13,
    borderRadius: 12,
    paddingHorizontal: 4,
  },
  actionIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  actionLabel: {
    fontSize: 16,
    fontFamily: "Inter_500Medium",
  },
});
