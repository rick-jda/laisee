export function Avatar({ src, name, size = 40 }: { src: string; name: string; size?: number }) {
  const style = { width: size, height: size, fontSize: size * 0.42 };
  // "No image" shows the letter, like no picture at all.
  return src && src !== "none" ? (
    <img className="avatar" src={src} alt="" style={style} />
  ) : (
    <span className="avatar placeholder" style={style} aria-hidden>
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
