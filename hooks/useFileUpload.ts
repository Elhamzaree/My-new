import { useAuth } from "@/contexts/AuthContext";
import { useCallback, useState } from "react";

const API_BASE = `https://${process.env.EXPO_PUBLIC_DOMAIN}`;

export interface UploadResult {
  objectPath: string;
  fileName: string;
  fileMimeType: string;
  fileSize: number;
}

export function useFileUpload() {
  const { token } = useAuth();
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const uploadFile = useCallback(
    async (options: {
      uri: string;
      name: string;
      mimeType: string;
      size?: number;
    }): Promise<UploadResult> => {
      setIsUploading(true);
      setUploadProgress(0);
      try {
        const fileResp = await fetch(options.uri);
        const blob = await fileResp.blob();
        setUploadProgress(30);

        const uploadUrl = `${API_BASE}/api/storage/uploads/file`;
        const resp = await fetch(uploadUrl, {
          method: "POST",
          headers: {
            "Content-Type": options.mimeType || "application/octet-stream",
            "X-File-Name": encodeURIComponent(options.name),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: blob,
        });

        setUploadProgress(90);
        if (!resp.ok) {
          const err = await resp.json().catch(() => ({}));
          throw new Error((err as any).error || `Upload failed: ${resp.status}`);
        }
        const data = await resp.json() as { objectPath: string };
        setUploadProgress(100);
        return {
          objectPath: data.objectPath,
          fileName: options.name,
          fileMimeType: options.mimeType,
          fileSize: options.size ?? blob.size,
        };
      } finally {
        setIsUploading(false);
      }
    },
    [token]
  );

  return { uploadFile, isUploading, uploadProgress };
}
