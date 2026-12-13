import { ImageResponse } from "next/og";

export const alt =
  "N.O.V.A v2.0 (Neural Orchestration and Virtual Assistant) — Intelligence at the speed of thought.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px",
          backgroundColor: "#000000",
          backgroundImage:
            "radial-gradient(circle at 18% 20%, rgba(168,85,32,0.28), transparent 52%), radial-gradient(circle at 82% 25%, rgba(109,40,217,0.28), transparent 55%), radial-gradient(circle at 30% 88%, rgba(52,211,153,0.22), transparent 52%)",
          color: "#fafafa",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "16px",
            fontSize: "24px",
            letterSpacing: "0.18em",
            fontWeight: 700,
            color: "#34d399",
          }}
        >
          <span>N.O.V.A</span>
          <span style={{ color: "#52525b" }}>·</span>
          <span style={{ fontSize: "16px", letterSpacing: "0.18em", color: "#a1a1aa" }}>
            V2.0 · NEURAL ORCHESTRATION AND VIRTUAL ASSISTANT
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "960px" }}>
          <div style={{ fontSize: "64px", fontWeight: 700, lineHeight: 1.05, letterSpacing: "-0.04em" }}>
            Intelligence at the speed of thought.
          </div>
          <div style={{ fontSize: "24px", lineHeight: 1.45, color: "#a1a1aa" }}>
            Local-first Ollama reasoning, user-authorized screen perception, and isolated voice
            workflows for Windows.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: "24px",
            fontSize: "18px",
            color: "#a1a1aa",
          }}
        >
          <span>5-Layer Architecture</span>
          <span>·</span>
          <span>Ollama 127.0.0.1 (qwen3.5:4b)</span>
          <span>·</span>
          <span>faster-whisper + Piper TTS</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
