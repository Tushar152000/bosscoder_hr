/**
 * Christmas fly-by: Santa in his sleigh, pulled by two reindeer, glides across
 * the top of the page from left to right every ~30s, with a twinkling trail.
 * Drawn here in SVG; motion is CSS only (`.santa-flyby*` in globals.css), so it
 * costs nothing at runtime. Never takes clicks; hidden under reduced motion.
 */
export function SantaSleighFlyby() {
  return (
    <div aria-hidden="true" className="santa-flyby-track">
      <div className="santa-flyby">
        <div className="santa-flyby-bob">
          <svg viewBox="-34 -10 274 92" width="230" height="77" focusable="false">
            {/* Sparkle trail */}
            <g fill="#FCD34D">
              <Star x={-26} y={46} s={3.2} delay="0s" />
              <Star x={-16} y={60} s={2.4} delay="0.3s" />
              <Star x={-8} y={38} s={2} delay="0.6s" />
              <Star x={-2} y={56} s={2.8} delay="0.15s" />
              <Star x={-20} y={30} s={1.6} delay="0.45s" />
            </g>

            {/* Reins from Santa's mitten to each reindeer */}
            <g fill="none" stroke="#E8B23A" strokeWidth="1.3" strokeLinecap="round">
              <path d="M97 34 Q 125 40 145 44" />
              <path d="M97 34 Q 160 42 205 40" />
            </g>

            {/* Sleigh: gift sack and present behind Santa */}
            <ellipse cx="34" cy="34" rx="12" ry="12.5" fill="#9C6B3C" />
            <path d="M30 23 Q 34 19 38 23" stroke="#6B4423" strokeWidth="2" fill="none" strokeLinecap="round" />
            <rect x="40" y="29" width="13" height="12" rx="1.5" fill="#2E9E5B" />
            <rect x="45.3" y="29" width="2.4" height="12" fill="#FCD34D" />
            <rect x="40" y="33.8" width="13" height="2.4" fill="#FCD34D" />

            {/* Santa */}
            <path d="M56 41 C 56 28, 62 23, 70 23 C 78 23, 84 28, 84 41 Z" fill="#D42338" />
            <rect x="57.5" y="35.5" width="25" height="3.2" rx="1" fill="#1F2937" />
            <rect x="68" y="35.2" width="4" height="3.8" rx="0.6" fill="#FCD34D" />
            <circle cx="70" cy="18" r="7" fill="#F5C9A5" />
            <path d="M62.6 17.5 C 62.6 29, 77.4 29, 77.4 17.5 C 74 22, 66 22, 62.6 17.5 Z" fill="#FFFFFF" />
            <circle cx="72.5" cy="16" r="0.9" fill="#1F2937" />
            <circle cx="74.5" cy="18.6" r="1.3" fill="#F09A8A" />
            <path d="M62 13 Q 69 0 80 7 Q 85 10 86 15 Q 81 11 77 13 Z" fill="#D42338" />
            <rect x="61" y="11.4" width="18" height="4.2" rx="2.1" fill="#FFFFFF" />
            <circle cx="86.2" cy="15.6" r="2.6" fill="#FFFFFF" />
            <path d="M80 31 Q 90 29 96 33" stroke="#D42338" strokeWidth="5" fill="none" strokeLinecap="round" />
            <circle cx="97" cy="34" r="2.8" fill="#1F2937" />

            {/* Sleigh body and runners */}
            <path d="M18 58 C 18 44, 30 40, 40 40 L 92 40 C 97 40, 99 44, 97 50 L 93 62 C 92 65, 89 66, 86 66 L 28 66 C 22 66, 18 63, 18 58 Z" fill="#C8102E" />
            <path d="M22 47 L 95 47" stroke="#E8B23A" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M26 59 C 40 56, 70 56, 90 59" stroke="#9E0B22" strokeWidth="1.6" fill="none" opacity="0.6" />
            <g fill="none" stroke="#E8B23A" strokeWidth="3" strokeLinecap="round">
              <path d="M14 74 L 92 74 C 101 74, 105 70, 104 64" />
              <path d="M14 74 C 7 74, 7 66, 13 66" />
              <path d="M32 66 L 30 74" />
              <path d="M80 66 L 82 74" />
            </g>

            {/* Reindeer */}
            <Reindeer x={108} y={30} delay="0s" />
            <Reindeer x={166} y={24} delay="0.22s" lead />
          </svg>
        </div>
      </div>
    </div>
  );
}

function Star({ x, y, s, delay }: { x: number; y: number; s: number; delay: string }) {
  return (
    <path
      className="santa-star"
      style={{ animationDelay: delay }}
      d={`M${x} ${y - s} L${x + s * 0.3} ${y - s * 0.3} L${x + s} ${y} L${x + s * 0.3} ${y + s * 0.3} L${x} ${y + s} L${x - s * 0.3} ${y + s * 0.3} L${x - s} ${y} L${x - s * 0.3} ${y - s * 0.3} Z`}
    />
  );
}

function Reindeer({ x, y, delay, lead = false }: { x: number; y: number; delay: string; lead?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="santa-deer" style={{ animationDelay: delay }}>
        {/* Legs, mid-gallop */}
        <g fill="none" stroke="#6B4423" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M30 27 L 38 33 L 41 37" />
          <path d="M27 28 L 32 35 L 33 40" />
          <path d="M10 27 L 4 33 L 0 36" />
          <path d="M13 28 L 9 35 L 7 40" />
        </g>
        {/* Body, belly, tail */}
        <ellipse cx="20" cy="22" rx="16" ry="8" fill="#8B5A2B" />
        <ellipse cx="22" cy="25.5" rx="10" ry="3.2" fill="#B07D4F" opacity="0.7" />
        <path d="M4.5 18 C 1 16, 1 13, 3.5 12.5 C 5 14, 5.5 16, 4.5 18 Z" fill="#F5E6D3" />
        {/* Neck and head */}
        <path d="M30 17 C 34 12, 36 8, 38 6 L 43 6 C 46 6, 48 8, 47 10.5 L 41 12.5 C 39 16, 37 20, 34 22.5 Z" fill="#8B5A2B" />
        <path d="M38.2 6 L 34.6 3 L 39.6 4.6 Z" fill="#6B4423" />
        {/* Antlers */}
        <g fill="none" stroke="#6B4423" strokeWidth="1.6" strokeLinecap="round">
          <path d="M39 5 C 37 0, 36 -3, 33 -6" />
          <path d="M36.3 -1.6 L 32.2 -1" />
          <path d="M41.2 5 C 42 0, 44 -3, 47 -5.5" />
          <path d="M43.2 -1.2 L 47.4 -0.2" />
        </g>
        <circle cx="42.2" cy="8" r="0.85" fill="#111827" />
        <circle cx="47.6" cy="9.2" r={lead ? 2 : 1.4} fill={lead ? '#E11D48' : '#3B2416'} />
        {lead && <circle cx="47.6" cy="9.2" r="3.6" fill="#E11D48" opacity="0.25" />}
        {/* Collar and bell */}
        <path d="M33 18.5 L 36.4 22.6" stroke="#D42338" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="35.6" cy="23.8" r="1.6" fill="#FCD34D" />
      </g>
    </g>
  );
}
