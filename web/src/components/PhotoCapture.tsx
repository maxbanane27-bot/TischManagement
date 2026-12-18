import { useEffect, useRef, useState } from 'react';
import { Camera, ImageUp, Trash2 } from 'lucide-react';
import { Button } from './ui';

/** Downscale an image source to a JPEG data URL (max 480 px) */
function toDataUrl(source: CanvasImageSource, w: number, h: number): string {
  const max = 480;
  const f = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * f);
  canvas.height = Math.round(h * f);
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export function PhotoCapture({ current, onChange }: { current: string | null; onChange: (dataUrl: string | null) => void }) {
  const [camera, setCamera] = useState(false);
  const [error, setError] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraAvailable = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  const stop = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamera(false);
  };
  useEffect(() => stop, []);

  const startCamera = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
      streamRef.current = stream;
      setCamera(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
        }
      });
    } catch {
      setError('Kamera nicht verfügbar. Bitte ein Bild hochladen.');
    }
  };

  const snap = () => {
    const v = videoRef.current;
    if (!v) return;
    onChange(toDataUrl(v, v.videoWidth, v.videoHeight));
    stop();
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      onChange(toDataUrl(img, img.naturalWidth, img.naturalHeight));
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex h-48 w-48 items-center justify-center overflow-hidden rounded-2xl bg-slate-100 ring-1 ring-slate-200">
        {camera ? (
          <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
        ) : current ? (
          <img src={current} alt="Mitgliedsfoto" className="h-full w-full object-cover" />
        ) : (
          <Camera className="h-12 w-12 text-slate-300" />
        )}
      </div>
      {camera ? (
        <div className="flex gap-2">
          <Button size="sm" onClick={stop}>
            Abbrechen
          </Button>
          <Button size="sm" variant="primary" onClick={snap} icon={<Camera className="h-4 w-4" />}>
            Aufnehmen
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap justify-center gap-2">
          {cameraAvailable && (
            <Button size="sm" onClick={startCamera} icon={<Camera className="h-4 w-4" />}>
              Kamera
            </Button>
          )}
          <Button size="sm" onClick={() => fileRef.current?.click()} icon={<ImageUp className="h-4 w-4" />}>
            Bild wählen
          </Button>
          {current && (
            <Button size="sm" variant="ghost" onClick={() => onChange(null)} aria-label="Foto entfernen">
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      {error && <p className="text-center text-xs text-red-600">{error}</p>}
    </div>
  );
}
