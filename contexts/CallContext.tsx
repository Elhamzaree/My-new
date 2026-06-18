import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Animated,
  Easing,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  Vibration,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { router } from "expo-router";
import { useAuth } from "@/contexts/AuthContext";
import { useSocket } from "@/contexts/SocketContext";

export interface ActiveCall {
  userId: number;
  name: string;
  avatarUrl: string | null;
  type: "audio" | "video";
  callId: number;
  isIncoming: boolean;
  offer?: RTCSessionDescriptionInit;
}

interface CallContextValue {
  activeCall: ActiveCall | null;
  initiateCall: (userId: number, name: string, avatarUrl: string | null, type: "audio" | "video") => void;
  endCall: (callId: number, toUserId: number, duration?: number) => void;
  answerCall: (callId: number, toUserId: number, answer: RTCSessionDescriptionInit) => void;
  sendIceCandidate: (callId: number, toUserId: number, candidate: RTCIceCandidateInit) => void;
  onRemoteAnswer: ((answer: RTCSessionDescriptionInit) => void) | null;
  onRemoteIce: ((candidate: RTCIceCandidateInit) => void) | null;
  setOnRemoteAnswer: (fn: ((answer: RTCSessionDescriptionInit) => void) | null) => void;
  setOnRemoteIce: (fn: ((candidate: RTCIceCandidateInit) => void) | null) => void;
}

const CallCtx = createContext<CallContextValue | null>(null);

export function useCall() {
  const ctx = useContext(CallCtx);
  if (!ctx) throw new Error("useCall must be used within CallProvider");
  return ctx;
}

interface IncomingCall {
  callerId: number;
  callerName: string;
  callerAvatar: string | null;
  type: "audio" | "video";
  callId: number;
  offer?: RTCSessionDescriptionInit;
}

function IncomingCallOverlay({
  call,
  onAccept,
  onDecline,
}: {
  call: IncomingCall;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const slideY = useRef(new Animated.Value(-200)).current;
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.timing(slideY, {
      toValue: 0,
      duration: 350,
      easing: Easing.out(Easing.back(1.2)),
      useNativeDriver: true,
    }).start();
    const pulsing = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.08, duration: 600, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: true }),
      ])
    );
    pulsing.start();
    Vibration.vibrate([0, 400, 200, 400, 200, 400]);
    return () => { pulsing.stop(); Vibration.cancel(); };
  }, []);

  const initials = call.callerName?.slice(0, 2).toUpperCase() || "?";

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent>
      <Animated.View style={[styles.overlay, { transform: [{ translateY: slideY }] }]}>
        <View style={styles.incomingCard}>
          <Text style={styles.incomingLabel}>
            Incoming {call.type === "video" ? "Video" : "Voice"} Call
          </Text>
          <Animated.View style={[styles.avatarWrapper, { transform: [{ scale: pulse }] }]}>
            <View style={styles.avatarCircle}>
              <Text style={styles.avatarInitials}>{initials}</Text>
            </View>
          </Animated.View>
          <Text style={styles.callerName}>{call.callerName}</Text>
          <View style={styles.incomingActions}>
            <TouchableOpacity style={[styles.callBtn, styles.declineBtn]} onPress={onDecline}>
              <Feather name="phone-off" size={26} color="#fff" />
            </TouchableOpacity>
            <TouchableOpacity style={[styles.callBtn, styles.acceptBtn]} onPress={onAccept}>
              <Feather name={call.type === "video" ? "video" : "phone"} size={26} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      </Animated.View>
    </Modal>
  );
}

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { socket } = useSocket();
  const { user } = useAuth();
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCall | null>(null);
  const onRemoteAnswerRef = useRef<((a: RTCSessionDescriptionInit) => void) | null>(null);
  const onRemoteIceRef = useRef<((c: RTCIceCandidateInit) => void) | null>(null);

  useEffect(() => {
    if (!socket) return;

    const onIncoming = (data: any) => {
      setIncomingCall({
        callerId: data.callerId,
        callerName: data.callerName || `User ${data.callerId}`,
        callerAvatar: data.callerAvatar || null,
        type: data.type || "audio",
        callId: data.callId,
        offer: data.offer,
      });
    };

    const onAnswered = (data: any) => {
      onRemoteAnswerRef.current?.(data.answer);
    };

    const onIce = (data: any) => {
      onRemoteIceRef.current?.(data.candidate);
    };

    const onEnded = () => {
      setActiveCall(null);
      try { router.back(); } catch {}
    };

    const onRejected = () => {
      setActiveCall(null);
      try { router.back(); } catch {}
    };

    socket.on("incoming_call", onIncoming);
    socket.on("call_answered", onAnswered);
    socket.on("call_ice_candidate", onIce);
    socket.on("call_ended", onEnded);
    socket.on("call_rejected", onRejected);
    return () => {
      socket.off("incoming_call", onIncoming);
      socket.off("call_answered", onAnswered);
      socket.off("call_ice_candidate", onIce);
      socket.off("call_ended", onEnded);
      socket.off("call_rejected", onRejected);
    };
  }, [socket]);

  const initiateCall = useCallback(
    (userId: number, name: string, avatarUrl: string | null, type: "audio" | "video") => {
      const tempId = Date.now();
      const call: ActiveCall = { userId, name, avatarUrl, type, callId: tempId, isIncoming: false };
      setActiveCall(call);
      router.push({ pathname: "/call/[userId]", params: { userId: String(userId), callId: String(tempId), type, incoming: "false", name } });
    },
    []
  );

  const handleAccept = useCallback(() => {
    if (!incomingCall) return;
    const call: ActiveCall = {
      userId: incomingCall.callerId,
      name: incomingCall.callerName,
      avatarUrl: incomingCall.callerAvatar,
      type: incomingCall.type,
      callId: incomingCall.callId,
      isIncoming: true,
      offer: incomingCall.offer,
    };
    setActiveCall(call);
    setIncomingCall(null);
    router.push({
      pathname: "/call/[userId]",
      params: {
        userId: String(incomingCall.callerId),
        callId: String(incomingCall.callId),
        type: incomingCall.type,
        incoming: "true",
        name: incomingCall.callerName,
        offer: incomingCall.offer ? JSON.stringify(incomingCall.offer) : "",
      },
    });
  }, [incomingCall]);

  const handleDecline = useCallback(() => {
    if (!incomingCall || !socket) return;
    socket.emit("call_reject", { to: incomingCall.callerId, callId: incomingCall.callId });
    setIncomingCall(null);
  }, [incomingCall, socket]);

  const endCall = useCallback((callId: number, toUserId: number, duration?: number) => {
    socket?.emit("call_end", { to: toUserId, callId, duration: duration || 0 });
    setActiveCall(null);
  }, [socket]);

  const answerCall = useCallback((callId: number, toUserId: number, answer: RTCSessionDescriptionInit) => {
    socket?.emit("call_answer", { to: toUserId, answer, callId });
  }, [socket]);

  const sendIceCandidate = useCallback((callId: number, toUserId: number, candidate: RTCIceCandidateInit) => {
    socket?.emit("call_ice_candidate", { to: toUserId, candidate, callId });
  }, [socket]);

  return (
    <CallCtx.Provider
      value={{
        activeCall,
        initiateCall,
        endCall,
        answerCall,
        sendIceCandidate,
        onRemoteAnswer: onRemoteAnswerRef.current,
        onRemoteIce: onRemoteIceRef.current,
        setOnRemoteAnswer: (fn) => { onRemoteAnswerRef.current = fn; },
        setOnRemoteIce: (fn) => { onRemoteIceRef.current = fn; },
      }}
    >
      {children}
      {incomingCall && (
        <IncomingCallOverlay
          call={incomingCall}
          onAccept={handleAccept}
          onDecline={handleDecline}
        />
      )}
    </CallCtx.Provider>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    alignItems: "center",
    paddingTop: Platform.OS === "android" ? 32 : 50,
    paddingHorizontal: 16,
  },
  incomingCard: {
    width: "100%",
    backgroundColor: "#1a1a2e",
    borderRadius: 28,
    padding: 28,
    alignItems: "center",
    gap: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 20,
    elevation: 20,
  },
  incomingLabel: {
    fontSize: 13,
    color: "rgba(255,255,255,0.6)",
    fontFamily: "Inter_500Medium",
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  avatarWrapper: { marginVertical: 8 },
  avatarCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "#6366f1",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitials: { fontSize: 30, color: "#fff", fontFamily: "Inter_600SemiBold" },
  callerName: { fontSize: 22, color: "#fff", fontFamily: "Inter_600SemiBold", textAlign: "center" },
  incomingActions: { flexDirection: "row", gap: 40, marginTop: 8 },
  callBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  declineBtn: { backgroundColor: "#ef4444" },
  acceptBtn: { backgroundColor: "#22c55e" },
});
