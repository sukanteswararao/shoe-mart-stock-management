// Layered vector paths keep the moving shoe crisp across phone and desktop widths.
export function Sneaker() {
  return <svg viewBox="0 0 480 220" className="sneaker" aria-hidden="true">
    <defs>
      <linearGradient id="leather" x2=".4" y2="1">
        <stop stopColor="#fff"/><stop offset=".72" stopColor="#f6faff"/><stop offset="1" stopColor="#c8dafe"/>
      </linearGradient>
      <linearGradient id="suede" x2=".2" y2="1">
        <stop stopColor="#6395ff"/><stop offset="1" stopColor="#1f52e6"/>
      </linearGradient>
      <radialGradient id="shadow"><stop stopColor="#214daf" stopOpacity=".32"/><stop offset="1" stopColor="#5079cb" stopOpacity="0"/></radialGradient>
      <pattern id="mesh" width="5" height="5" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r=".8" fill="#758dc1"/>
      </pattern>
    </defs>
    <g stroke="#fff" strokeWidth="1.5" opacity=".78" fill="none">
      {[0,1,2,3,4,5,6].map(i=><ellipse key={i} cx="278" cy="118" rx={160+i*17} ry={81+i*12} transform="rotate(-23 278 118)"/>)}
    </g>
    <ellipse cx="244" cy="201" rx="144" ry="13" fill="url(#shadow)"/>
    <g className="float">
      <g transform="translate(236 112) rotate(-14) translate(-236 -112)" stroke="#122d69" strokeLinejoin="round" strokeLinecap="round" strokeWidth="2.6">
        <path d="M104 121Q91 94 94 64L85 44Q83 37 93 38L109 57L139 68Z" fill="#1744bd"/>
        <path d="M92 129Q84 105 102 67Q103 49 118 56Q129 61 148 76Q166 85 193 73L195 47Q197 34 209 40L243 78L289 105Q301 112 326 119Q379 127 381 151L259 168L95 154Z" fill="url(#leather)"/>
        <path d="M103 65Q113 60 138 80Q159 95 201 76L195 66Q168 86 147 72Q108 38 103 65" fill="#172d65"/>
        <path d="M99 77Q121 91 142 95L136 139H90Q85 104 99 77Z" fill="url(#suede)"/>
        <path d="M99 84L128 99L123 118L95 110Z" fill="#fff" strokeWidth="1.6"/>
        <path d="M87 122L143 125Q172 130 206 121L258 114L305 125L371 140L381 157L357 171L291 181H238L177 170H90Z" fill="#102759"/>
        <path d="M217 66L291 107Q316 121 349 125L317 144L246 124L215 87Z" fill="url(#mesh)" stroke="none"/>
        <path d="M109 128L149 96Q157 91 168 93L210 84L198 99L159 116L142 135Z" fill="#bcd5ff" strokeWidth="1.8"/>
        <path d="M146 130L201 98L235 95L217 112L266 103L218 130L179 135L203 117L177 130Z" fill="url(#suede)" strokeWidth="2"/>
        <path d="M193 71L208 53L250 86L302 111L289 126L237 100L210 88L191 86Z" fill="url(#suede)"/>
        <path d="M288 138Q312 108 356 128Q379 133 382 152L328 162Z" fill="url(#suede)"/>
        <path d="M301 137Q327 118 358 136M102 92L120 102M148 107L185 94" fill="none" stroke="#fff" strokeDasharray="3 3" strokeWidth="1.5"/>
        {[0,1,2,3,4].map(i=><g key={i} transform={"translate("+(210+i*16)+" "+(78+i*9)+")"}>
          <circle r="5" fill="#162958"/>
          <path d="M0 0L11 -14Q15 -17 19 -12L7 3Q1 8 0 0" fill="#fff" strokeWidth="2"/>
        </g>)}
        <path d="M88 119Q124 116 156 124Q219 123 261 130L304 142Q347 153 378 144Q390 144 384 158Q359 178 290 176L203 162L99 156Q85 155 84 145Z" fill="url(#leather)"/>
        <path d="M94 128Q146 127 190 135L248 139L285 151M276 161Q352 173 381 152" stroke="#80a6ed" strokeWidth="2" fill="none"/>
        <path d="M86 145L204 154L241 164L297 170Q361 173 385 156L380 166Q354 185 284 181L235 174L210 165L169 165L164 170L91 162Z" fill="#234fce"/>
        <path d="M99 135L157 140Q165 141 160 149L99 143Z" fill="#183772" strokeWidth="1.5"/>
        {[0,1,2,3,4,5].map(i=><path key={i} d={"M"+(100+i*10)+" 153l-2 7"} strokeWidth="2"/>)}
      </g>
    </g>
    <g fill="#fff">{[[55,109,1],[397,42,.8],[400,159,1.3],[140,24,.55]].map(([x,y,k])=>
      <path key={x} className="glint" transform={"translate("+x+" "+y+") scale("+k+")"} d="M0 -13Q1 0 12 0Q1 1 0 13Q-1 1 -12 0Q-1 -1 0 -13"/>)}</g>
  </svg>;
}

export function Thumbnail({ url, category }: { url?: string; category: string }) {
  return <span className="thumb">
    {url ? /* eslint-disable-next-line @next/next/no-img-element */
      <img src={url} alt="" loading="lazy"/> :
      <svg width="42" height="38" viewBox="0 0 52 44" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
        {category === "Slippers" || category === "Sandals" ?
          <g transform="rotate(25 26 22)">{[7,27].map(x=>
            <g key={x} transform={"translate("+x+" 4)"}>
              <path d="M1 9Q0 0 9 0T17 11L15 29Q14 36 8 36T2 29Z" fill="white"/>
              <path d="M1 10Q9 6 17 10L16 18Q9 14 2 18Z" fill="currentColor" fillOpacity=".26"/>
              <path d="M5 24H12M6 27H11" opacity=".6"/>
            </g>)}</g> :
          <g transform="rotate(-12 26 22)"><path d="M5 12V32H48Q50 24 39 23L22 10Q16 19 5 12" fill="white"/><path d="M5 26H48V32H5ZM5 15L14 20V26H5Z" fill="currentColor" fillOpacity=".23"/><path d="M26 14L22 18M30 17L26 21"/></g>}
      </svg>}
  </span>;
}
