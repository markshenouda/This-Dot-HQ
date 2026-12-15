import { useEffect, useRef, useState, type Ref } from "react";
import {
  PHOTO_BOOTH,
  PHOTO_POSES,
  PHOTO_POSE_IDS,
  PHOTO_REACTIONS,
  PHOTO_REACTION_IDS,
  type PhotoBoothAction,
  type PhotoBoothSubject,
} from "@shared/photoBooth";
import { bus } from "../game/bus";
import { net } from "../game/net";
import { BOOTH_IMAGE, PhotoBoothCamera, photoDate } from "../game/three/PhotoBoothCamera";
import { useGame } from "../store";
import { downloadFile, saveFile } from "./computer/desktopFiles";
import { CloseIcon } from "./icons";
import "./photoBooth.css";

interface Print {
  image: string;
  title: string;
  description: string;
  capturedAt: number;
}

function PhotoChoices<Id extends string>({ label, ids, options, selected, onSelect, firstButton }: {
  label: string;
  ids: readonly Id[];
  options: Record<Id, { label: string; emoji: string }>;
  selected: Id;
  onSelect: (id: Id) => void;
  firstButton?: Ref<HTMLButtonElement>;
}) {
  return (
    <div className="photo-station-choices" role="group" aria-label={label}>
      <span className="photo-station-label">{label}</span>
      <div className="photo-station-options">
        {ids.map((id, index) => (
          <button key={id} ref={index === 0 ? firstButton : undefined}
            type="button" className="secondary-button" aria-pressed={selected === id}
            onClick={() => onSelect(id)}>
            <span aria-hidden="true">{options[id].emoji}</span>{options[id].label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function PhotoBoothPanel() {
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const setPanel = useGame((state) => state.setWorldPanel);
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const firstReaction = useRef<HTMLButtonElement>(null);
  const camera = useRef<PhotoBoothCamera | null>(null);
  const [print, setPrint] = useState<Print | null>(null);
  const [showPrint, setShowPrint] = useState(false);
  const [notice, setNotice] = useState("");
  const [cameraReady, setCameraReady] = useState(true);
  const [seconds, setSeconds] = useState(0);

  const booth = view?.photoBooth;
  const members = booth?.members ?? [];
  const subjects = members.flatMap((member): PhotoBoothSubject[] => {
    const player = view?.players.find(({ id }) => id === member.id);
    if (!player) return [];
    const { name, preset, appearance } = player;
    return [{ ...member, name, preset, appearance }];
  });
  const self = members.find(({ id }) => id === selfId);
  const queued = Boolean(self);
  const host = subjects[0];
  const photographer = selfId === members[0]?.id;
  const full = members.length >= PHOTO_BOOTH.capacity;
  const captureAt = booth?.captureAt ?? 0;
  const capturing = Boolean(captureAt && captureAt !== print?.capturedAt);
  const showingPrint = Boolean(print && showPrint && !capturing);
  const close = () => setPanel(null);

  useEffect(() => {
    dialog.current?.showModal();
    try {
      camera.current = new PhotoBoothCamera();
    } catch {
      setCameraReady(false);
    }
    const unsubscribe = bus.on("photo-booth:photo", (photo) => {
      const player = photo.subjects.find(({ id }) => id === net.selfId);
      if (!player) return;
      try {
        const image = camera.current?.capture(photo);
        if (!image) throw new Error("Camera unavailable");
        const date = photoDate(photo.capturedAt);
        const title = `This Dot HQ Photo Booth – ${date}`;
        const names = photo.subjects.map(({ name }) => name);
        setPrint({ image, title, capturedAt: photo.capturedAt, description: `Group photo of ${names.join(", ")}, taken ${date}` });
        setShowPrint(true);
        try {
          saveFile(player.name, { id: photo.id, kind: "photo", title, image, created: photo.capturedAt });
          setNotice("Saved to your File Cabinet.");
        } catch {
          setNotice("Your File Cabinet couldn’t save this photo. You can still download it.");
        }
      } catch {
        setNotice("The camera couldn’t develop your copy. You can try another photo.");
      }
    });
    return () => {
      unsubscribe();
      camera.current?.dispose();
      camera.current = null;
    };
  }, []);

  useEffect(() => {
    const canvas = preview.current;
    if (!canvas) return;
    camera.current?.preview(canvas, self ? subjects : []);
  });

  useEffect(() => {
    if (queued && !showingPrint) firstReaction.current?.focus({ preventScroll: true });
  }, [queued, showingPrint]);

  useEffect(() => {
    if (!captureAt) return;
    const update = () => setSeconds(Math.max(0, Math.ceil((captureAt - net.serverNow()) / 1000)));
    update();
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [captureAt]);

  const send = (action: PhotoBoothAction) => {
    if (!net.connected) {
      setNotice("Reconnecting to the office. Try again in a moment.");
      return;
    }
    setNotice("");
    net.photoBooth(action);
  };

  return (
    <dialog ref={dialog} className="photo-station" aria-labelledby="photo-station-title" onCancel={(event) => {
      event.preventDefault();
      close();
    }}>
      <header className="photo-station-header">
        <h2 id="photo-station-title">Photo Booth</h2>
        {self && cameraReady && !showingPrint && <span className="photo-station-live">Live</span>}
        <button type="button" className="secondary-button photo-station-exit" aria-label="Exit Photo Booth" onClick={close}>
          <CloseIcon size={16} /><span>Step out</span>
        </button>
      </header>

      <div className={`photo-station-view${showingPrint ? " is-print" : ""}`}>
        <div className="photo-station-stage" aria-hidden={showingPrint || undefined}>
          <canvas ref={preview} width={BOOTH_IMAGE.width} height={BOOTH_IMAGE.height} role="img"
            aria-label={self ? "Live group portrait preview" : "Inside the Photo Booth"} />
          {cameraReady && <span className="photo-station-corners" aria-hidden="true" />}
          {!cameraReady && <p className="photo-station-unavailable" role="status">Camera unavailable on this device</p>}
          {self && capturing && <div className="photo-station-countdown" aria-label="Shutter countdown">
            <strong>{seconds || "Smile!"}</strong>
          </div>}
        </div>
        {showingPrint && print && <img className="photo-station-print" src={print.image} alt={print.description} />}
      </div>

      <footer className="photo-station-dock">
        {self && !showingPrint && (
          <>
            <PhotoChoices label="Expression" ids={PHOTO_REACTION_IDS} options={PHOTO_REACTIONS}
              selected={self.reaction} firstButton={firstReaction}
              onSelect={(reaction) => send({ action: "react", reaction })} />
            <PhotoChoices label="Pose" ids={PHOTO_POSE_IDS} options={PHOTO_POSES}
              selected={self.pose} onSelect={(pose) => send({ action: "pose", pose })} />
          </>
        )}

        <div className="photo-station-controls">
          <div className="photo-station-info">
            <div className="photo-station-queue">
              <span>Queue</span>
              <span aria-label={`${members.length} of ${PHOTO_BOOTH.capacity} places filled`}>{members.length} / {PHOTO_BOOTH.capacity}</span>
            </div>
            {subjects.length > 0 && <ul className="photo-station-roster" aria-label="People in the photo booth">
              {subjects.map(({ id, name }, index) => (
                <li key={id} className={index === 0 ? "is-photographer" : undefined}>
                  {name}{id === selfId && <small> (you)</small>}
                  {index === 0 && <small> · Photographer</small>}
                </li>
              ))}
            </ul>}
          </div>
          <div className="photo-station-actions">
            {!self && <button type="button" className="primary-button" disabled={full || capturing} onClick={() => send({ action: "join" })}>
              {capturing ? "Photo in progress" : full ? "Queue full" : "Join queue"}
            </button>}
            {photographer && <button type="button" className="primary-button" disabled={capturing} onClick={() => {
              setShowPrint(false);
              send({ action: "capture" });
            }}>{capturing ? "Taking photo…" : print ? "Take another photo" : "Take photo"}</button>}
            {print && <button type="button" className="secondary-button" onClick={() => downloadFile(print.image, print.title)}>Download photo</button>}
            {showingPrint && <button type="button" className="text-button" onClick={() => setShowPrint(false)}>Back to camera</button>}
          </div>
        </div>

        <p className="photo-station-notice" role="status">
          {notice || (self && capturing ? "Hold your pose." : self && !photographer ? `${host?.name ?? "The photographer"} controls the shutter.` : !self ? "The first person in line runs the camera." : "")}
        </p>
      </footer>
    </dialog>
  );
}
