import { useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";

const origin = "http://visualmania.localhost";

export default function VisualMania({ t }) {
  const panel = useRef(null);
  const frame = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [src, setSrc] = useState("");
  useEffect(() => {
    const shell = panel.current.closest(".shell");
    const update = () => {
      const theme = shell?.classList.contains("light") ? "light" : "dark";
      const lang = document.documentElement.lang || "zh";
      const current = frame.current;
      if (current && new URL(current.src).searchParams.get("lang") === lang) {
        current.contentWindow.postMessage(
          { type: "atlas-theme", theme },
          origin,
        );
      } else {
        setSrc(origin + "/index.html?" + new URLSearchParams({ theme, lang }));
      }
    };
    const observer = new MutationObserver(update);
    if (shell) observer.observe(shell, { attributeFilter: ["class"] });
    observer.observe(document.documentElement, { attributeFilter: ["lang"] });
    update();
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const escape = (e) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  const Icon = expanded ? Minimize2 : Maximize2;
  return (
    <section
      ref={panel}
      style={
        expanded
          ? {
              position: "fixed",
              inset: 0,
              zIndex: 180,
              background: "var(--bg)",
              padding: 8,
            }
          : { minWidth: 0 }
      }
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 8,
        }}
      >
        <small>VisualMania · undht · AGPL-3.0</small>
        <button onClick={() => setExpanded(!expanded)}>
          <Icon size={15} />
          {expanded
            ? t("恢复窗口", "Restore")
            : t("展开工作区", "Expand workspace")}
        </button>
      </div>
      {src && (
        <iframe
          ref={frame}
          title="VisualMania"
          src={src}
          sandbox="allow-scripts allow-same-origin allow-downloads"
          referrerPolicy="no-referrer"
          style={{
            width: "100%",
            display: "block",
            height: expanded
              ? "calc(100vh - 66px)"
              : "max(640px, calc(100vh - 236px))",
            border: "1px solid var(--line)",
            borderRadius: 12,
          }}
        />
      )}
    </section>
  );
}
