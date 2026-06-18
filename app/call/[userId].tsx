import { Feather } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useCall } from "@/contexts/CallContext";
import { useSocket } from "@/contexts/SocketContext";

type CallStatus = "calling" | "connecting" | "connected" | "ended";

export default function CallScreen() {
  const { userId, callId, type, incoming, name, offer } = useLocalSearchParams<{
    userId: string;
    callId: string;
    type: string;
    incoming: string;
    name: string;
    offer?: string;
  }>();
  const { socket } = useSocket();
  const { endCall, answerCall, sendIceCandidate, setOnRemoteAnswer, setOnRemoteIce } = useCall();

  const peerRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const [status, setStatus] = useState<CallStatus>(incoming === "true" ? "connecting" : "calling");
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const [duration, setDuration] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [actualCallId, setActualCallId] = useState(Number(callId) || 0);

  const isIncoming = incoming === "true";
  const targetUserId = Number(userId);
  const callType = (type as "audio" | "video") || "audio";

  useEffect(() => {
    if (Platform.OS !== "web") {
      if (!isIncoming) {
        socket?.emit("call_offer", {
          to: targetUserId,
          type: callType,
          callId: actualCallId,
          offer: null,
        });
      }
      setStatus(isIncoming ? "connected" : "calling");
      if (isIncoming) startTimer();
      return;
    }

    initWebRTC();
    return () => cleanup();
  }, []);

  function startTimer() {
    timerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
  }

  function cleanup() {
    if (timerRef.current) clearInterval(timerRef.current);
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    peerRef.current?.close();
    setOnRemoteAnswer(null);
    setOnRemoteIce(null);
  }

  async function initWebRTC() {
    try {
      const constraints = {
        audio: true,
        video: callType === "video",
      };

      const stream = await (navigator.mediaDevices as any).getUserMedia(constraints);
      localStreamRef.current = stream;

      const pc = new (window as any).RTCPeerConnection({
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" },
        ],
      });
      peerRef.current = pc;

      stream.getTracks().forEach((track: MediaStreamTrack) => pc.addTrack(track, stream));

      pc.onicecandidate = (event: RTCPeerConnectionIceEvent) => {
        if (event.candidate) {
          sendIceCandidate(actualCallId, targetUserId, event.candidate.toJSON());
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          setStatus("connected");
          startTimer();
        } else if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
          setStatus("ended");
        }
      };

      setOnRemoteIce((candidate) => {
        pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      });

      if (isIncoming && offer) {
        const parsedOffer = JSON.parse(offer);
        await pc.setRemoteDescription(new RTCSessionDescription(parsedOffer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        answerCall(actualCallId, targetUserId, answer);
        setStatus("connected");
        startTimer();
      } else {
        const sdpOffer = await pc.createOffer();
        await pc.setLocalDescription(sdpOffer);

        socket?.emit("call_offer", {
          to: targetUserId,
          type: callType,
          callId: actualCallId,
          offer: sdpOffer,
        });
        setStatus("calling");

        setOnRemoteAnswer(async (answer) => {
          await pc.setRemoteDescription(new RTCSessionDescription(answer));
          setActualCallId((prev) => prev);
        });
      }
    } catch (err) {
      console.warn("WebRTC error:", err);
      socket?.emit("call_offer", {
        to: targetUserId,
        type: callType,
        callId: actualCallId,
        offer: null,
      });
      setStatus("calling");
    }
  }

  function handleEnd() {
    endCall(actualCallId, targetUserId, duration);
    cleanup();
    router.back();
  }

  function formatDuration(s: number) {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  }

  const statusText =
    status === "calling" ? "Calling..." :
    status === "connecting" ? "Connecting..." :
    status === "connected" ? formatDuration(duration) :
    "Call ended";

  const initials = name ? name.slice(0, 2).toUpperCase() : "?";

  return (
    <View style={styles.container}>
      {/* Background */}
      <View style={styles.bg} />

      {/* Top info */}
      <View style={styles.topInfo}>
        <Text style={styles.callTypeLabel}>
          {callType === "video" ? "Video Call" : "Voice Call"}
        </Text>
        <View style={styles.avatarCircle}>
          <Text style={styles.avatarText}>{initials}</Text>
        </View>
        <Text style={styles.callerName}>{name || `User ${userId}`}</Text>
        <Text style={styles.statusText}>{statusText}</Text>
      </View>

      {/* Controls */}
      <View style={styles.controls}>
        {Platform.OS === "web" && (
          <>
            <TouchableOpacity
              style={[styles.ctrlBtn, muted && styles.ctrlBtnActive]}
              onPress={() => {
                setMuted(!muted);
                localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = muted; });
              }}
            >
              <Feather name={muted ? "mic-off" : "mic"} size={24} color={muted ? "#fff" : "#fff"} />
              <Text style={styles.ctrlLabel}>{muted ? "Unmute" : "Mute"}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.ctrlBtn, styles.endBtn]} onPress={handleEnd}>
              <Feather name="phone-off" size={28} color="#fff" />
              <Text style={styles.ctrlLabel}>End</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.ctrlBtn, speaker && styles.ctrlBtnActive]} onPress={() => setSpeaker(!speaker)}>
              <Feather name="volume-2" size={24} color="#fff" />
              <Text style={styles.ctrlLabel}>Speaker</Text>
            </TouchableOpacity>
          </>
        )}

        {Platform.OS !== "web" && (
          <>
            <TouchableOpacity style={[styles.ctrlBtn, muted && styles.ctrlBtnActive]} onPress={() => setMuted(!muted)}>
              <Feather name={muted ? "mic-off" : "mic"} size={24} color="#fff" />
              <Text style={styles.ctrlLabel}>{muted ? "Unmute" : "Mute"}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.ctrlBtn, styles.endBtn]} onPress={handleEnd}>
              <Feather name="phone-off" size={28} color="#fff" />
              <Text style={styles.ctrlLabel}>End</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.ctrlBtn} onPress={() => setSpeaker(!speaker)}>
              <Feather name="volume-2" size={24} color="#fff" />
              <Text style={styles.ctrlLabel}>Speaker</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0f0f1a" },
  bg: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#0f0f1a",
  },
  topInfo: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  callTypeLabel: {
    fontSize: 13,
    color: "rgba(255,255,255,0.5)",
    fontFamily: "Inter_500Medium",
    textTransform: "uppercase",
    letterSpacing: 1.5,
    marginBottom: 12,
  },
  avatarCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: "#6366f1",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  avatarText: { fontSize: 38, color: "#fff", fontFamily: "Inter_600SemiBold" },
  callerName: { fontSize: 26, color: "#fff", fontFamily: "Inter_600SemiBold", textAlign: "center" },
  statusText: { fontSize: 16, color: "rgba(255,255,255,0.6)", fontFamily: "Inter_400Regular" },
  controls: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 28,
    paddingHorizontal: 32,
    paddingBottom: Platform.OS === "ios" ? 48 : 32,
  },
  ctrlBtn: {
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255,255,255,0.12)",
    width: 72,
    height: 72,
    borderRadius: 36,
    justifyContent: "center",
  },
  ctrlBtnActive: { backgroundColor: "#6366f1" },
  endBtn: { backgroundColor: "#ef4444", width: 80, height: 80, borderRadius: 40 },
  ctrlLabel: { fontSize: 11, color: "rgba(255,255,255,0.7)", fontFamily: "Inter_400Regular", position: "absolute", bottom: -20 },
});
