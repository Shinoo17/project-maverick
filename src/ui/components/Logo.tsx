/**
The Maverick mark: three peaks side by side, each hiding part of the next, so they read as stacked A's
and as aircraft in echelon. All edges share one slope, all bars one width and one gap. Takes the text colour.
*/
export function Logo({ height = 30 }: { height?: number }) {
  return <svg className="logo" viewBox="0 0 50.4 36" height={height} width={height * 1.4} fill="currentColor" aria-hidden="true">
    <path d="M0 36 21.6 0h8L8 36z M12 36 31.2 4l4 6.67L20 36z M24 36l13.2-22 13.2 22h-8l-5.2-8.67L32 36z" />
  </svg>
}
