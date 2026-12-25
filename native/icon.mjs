// The app icon: a shed whose siding is a piano keyboard.
export function icon(px) {
  // The mark sits a little larger at small Finder sizes.
  const scale = px <= 32 ? 1.1 : 1
  const keys = [0, 1, 2, 3]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="plate" x2=".2" y2="1"><stop stop-color="#f9b45f"/><stop offset=".55" stop-color="#e9782f"/><stop offset="1" stop-color="#c9501d"/></linearGradient>
    <linearGradient id="ivory" x2="0" y2="1"><stop stop-color="#fffdf8"/><stop offset="1" stop-color="#f1e9dd"/></linearGradient>
    <linearGradient id="ebony" x2="0" y2="1"><stop stop-color="#3a2f2b"/><stop offset="1" stop-color="#1b1513"/></linearGradient>
    <clipPath id="house"><path d="M478 266Q512 240 546 266L744 416Q768 435 768 466V726Q768 772 722 772H302Q256 772 256 726V466Q256 435 280 416Z"/></clipPath>
  </defs>
  <path fill="url(#plate)" d="M386 100H638C736 100 785 100 834 126Q876 148 898 190C924 239 924 288 924 386V638C924 736 924 785 898 834Q876 876 834 898C785 924 736 924 638 924H386C288 924 239 924 190 898Q148 876 126 834C100 785 100 736 100 638V386C100 288 100 239 126 190Q148 148 190 126C239 100 288 100 386 100Z"/>
  <path fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="5" d="M386 104H638C735 104 784 104 832 130Q873 151 894 192C920 240 920 289 920 386V638C920 735 920 784 894 832Q873 873 832 894C784 920 735 920 638 920H386C289 920 240 920 192 894Q151 873 130 832C104 784 104 735 104 638V386C104 289 104 240 130 192Q151 151 192 130C240 104 289 104 386 104Z"/>
  <g transform="translate(512 519) scale(${scale}) translate(-512 -519)">
    <path fill="#7c2b08" fill-opacity=".3" transform="translate(0 16)" d="M478 266Q512 240 546 266L744 416Q768 435 768 466V726Q768 772 722 772H302Q256 772 256 726V466Q256 435 280 416Z"/>
    <g clip-path="url(#house)">
      <rect x="250" y="230" width="524" height="550" fill="url(#ivory)"/>
      ${keys.slice(1).map((i) => `<rect x="${256 + i * 128 - 5}" y="300" width="10" height="480" fill="#d9cbb9"/>`).join("")}
      ${keys.slice(1).map((i) => `<rect x="${256 + i * 128 - 38}" y="200" width="76" height="400" rx="14" fill="url(#ebony)"/>`).join("")}
    </g>
  </g>
</svg>`
}
