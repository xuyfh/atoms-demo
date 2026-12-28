// A woodcut of Lake Kawaguchi. All artwork travels with the exported page.
export const scenery = `<svg xmlns="http://www.w3.org/2000/svg" class="landscape" aria-hidden="true" viewBox="0 0 1200 350" preserveAspectRatio="none">
<defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#56a4c8"/><stop offset=".46" stop-color="#add8dc"/><stop offset=".76" stop-color="#ffe3b6"/></linearGradient>
<linearGradient id="haze" x1=".12" x2=".82"><stop stop-color="#fff4d8" stop-opacity=".94"/><stop offset="1" stop-color="#fff5d9" stop-opacity="0"/></linearGradient>
<linearGradient id="fuji" x2=".1" y2="1"><stop stop-color="#143865"/><stop offset=".55" stop-color="#38689a"/><stop offset="1" stop-color="#92b0bc"/></linearGradient>
<linearGradient id="lake" x2=".1" y2="1"><stop stop-color="#bcddd8"/><stop offset=".35" stop-color="#72b2bf"/><stop offset="1" stop-color="#2a768d"/></linearGradient>
<linearGradient id="sun"><stop stop-color="#ff773d"/><stop offset="1" stop-color="#ef5230"/></linearGradient>
<filter id="paper" x="0" y="0" width="100%" height="100%"><feTurbulence baseFrequency=".66" type="fractalNoise" numOctaves="3" stitchTiles="stitch"/></filter>
<g id="cedar"><path d="M2 0L-3 11 0 10-6 19-2 18-9 28-3 26-12 38-1 35 0 43 3 43 4 35 15 38 7 25 12 27 6 17 10 18 4 10 7 11Z"/></g>
<g id="trees">
<use href="#cedar" transform="translate(0 14) scale(.73)"/><use href="#cedar" transform="translate(10 12) scale(.85)"/><use href="#cedar" transform="translate(24 0) scale(1.2)"/>
<use href="#cedar" transform="translate(40 12) scale(.74)"/><use href="#cedar" transform="translate(48 10) scale(.94)"/><use href="#cedar" transform="translate(64 19) scale(.69)"/>
</g>
<g id="crown">
<path d="M-55 5q-1-10 15-10-6-7 11-8-3-8 18-9 8-11 23-4 20-1 16 9 21-1 19 9 14 1 13 11l-18-2-11 4-11-3-16 5-11-3-10 4-14-5-8 3z"/>
<path d="M-24-12q-1-6 14-8 10-11 23-5 14-2 16 6l-14-1-14 4-7-2zM27-13q16-4 17 3l-7-1-4 2zM-53 1q8-10 20-4l-9 1z" fill="#89a05e" opacity=".7"/>
</g>
<g id="snowpeak">
<path fill="url(#fuji)" d="M283 241l85-21 57-19 57-23 50-22 35-18 42-24 40-29 34-31 8 2 13-4 9 3 9-2 15 2 7-2 36 29 40 30 52 32 59 28 85 33 130 34Z"/>
<path fill="#204f80" d="M360 227l87-28 63-28 68-37 36-22 59-44-44 48-17 11-19 17-24 12-30 25 45-21 61-48-21 33-29 19 21-11-27 21-85 34 48-28-35 13zM685 83l-24 45-8 24-30 20 17-19-25 9 29-21zM696 88l-15 43-21 44-52 35 64-32 17-20 39 25-24-35-1-29zM717 82l31 63 25 22-31-16 26 39 29 20-54-21-20-32-9-32zM740 67l41 37 57 46-18-6 48 31-40-14-27-18-38-21z"/>
<path fill="#80a7c3" d="M687 80l-22 51-41 53-63 24 62-33 31-48zM703 86l-3 72-21 35 11-31-5-8zM729 88l10 34 46 48-39-32-16-29 6 39-21-55zM757 84l54 59 31 21 34 16-35-21-35-31zM739 73l80 53 38 22 64 27 55 29-52-15-42-18-69-33z"/>
<path fill="#fee3c5" d="M505 167l61-30 44-25 37-27 35-32 10 2 13-4 8 3 10-2 14 2 7-2 36 29 41 30 51 32 54 26-56-21-37-19 16 16-29-20-12-4-27-22 12 17-28-24 10 18-19-19 11 20-24-24 10 26-13-15 25 41-28-30-6-14-2 21-10-30 2 24-7-8-15 47 8-34-8 13 7-31-20 30 3-14-41 42 22-30-17 10 10-14-17 13-25 11 28-22-33 17-18 15 10-13-23 13 4-7z"/>
<path fill="#fff9e7" d="M524 157l72-37 50-34 36-33 12 2 11-4 6 4 12-3 12 2 9-2 16 15-20-8 4 7-15-5 5 10-15-9 12 23-15-16-1 12-10-16-5 18 4 13-6-7-5 20 2-29-27 40 15-29-9 6 6-17-10 15-16 10 10-17-30 23-9 1 23-16-18 9-24 19 9-10-29 19 3-6z"/>
<path fill="#6688ad" d="M576 145l73-48 42-39-27 33-8 5-23 19 9-4zM656 109l36-44-14 26 3-7zM688 91l16-34-5 19 2 6-5-3zM703 90l4-24 5 30-6-19zM716 57l13 19-7-7 7 14-10-11zM740 58l42 33-25-16zM744 71l29 26-17-11z"/>
<path d="M767 78l73 55 66 34M778 110l43 35 51 27M551 164l58-31M693 153l-14 28-26 19M719 122l6 28 18 29" fill="none" stroke="#bdd2da" stroke-width="2"/>
</g>
</defs>
<rect width="1200" height="350" fill="url(#sky)"/>
<circle cx="913" cy="107" r="64" fill="url(#sun)"/>
<g fill="#fff5d7">
<path d="M140 72l111-9 13-6 63-3 81 4 36-2 17 6 57 4-82 4-72-1-98 5zM335 85l91-5 48 3 59-8 83 2-129 10zM738 36l67-6 37 1 32-3 55 6zM929 112l93-14 94-3-53 8-27-1-25 6z"/>
<path d="M814 120l78-4 21-4 45-1 63-6-46 8-33 2-21 4zM864 139l84-5 28-4 95-3 52-10 64 3-151 16-93 1z"/>
</g>
<path d="M0 167l60-18 73 29 30-10 63 10 26-16 50-1 19 10 40-14 43 21 64 7 76 46H0zM796 226l154-51 43-26 25-8 35 18 37-11 52-22 37 5 21-12v120z" fill="#809ca7"/>
<use href="#snowpeak"/>
<path d="M0 138l76 37 28 3 40 12 58 4 26 10 90 6 57-9 42-3 31-10 35 14 75 3 17-8 28-4 53 16 35 3 21-11 51-5 73 8 40-13 33 12 26-5 111-46 73 16 51-5v85H0z" fill="#4f808b"/>
<path d="M0 161l53 22 31 6 80 12 30 12 90-2 22 5 71 5 63-4 24-4 31 1 49 9 67-6 47 3 32-4 40 3 48-5 45 5 52-9 25 4 42-4 67-15 42-25 28-7 40-22 51 8 70-21v115H0z" fill="#256473"/>
<rect width="1200" y="226" height="124" fill="url(#lake)"/>
<use href="#snowpeak" transform="translate(0 372) scale(1 -.65)" opacity=".5"/>
<path fill="#fff1bc" d="M196 228H1132l-78 3-62-1-71 3-122-3H578l-59 4-148-4zM850 241l60-2 75 2-86 1zM876 247l52-3 28 3zM850 258l76-7 66 5-97-1zM887 268l36-5 31 3zM848 278l34-3 98-1-21 5zM893 284h73l-57 4zM826 296l64-4 66 2-74 1z"/>
<g opacity=".72" fill="#d7eddd">
<path d="M357 242l196-5 64 3 54-1 59 4-111-1-66 1zM576 254l42-4 31 3zM670 262l74-4 19 2 82 1zM510 276l104-3 86 3-56-1zM753 286l72-2 30 2zM513 311l90-5 98 2zM601 321l141-4 79 2zM495 332l72-4 109 3zM787 303l87-2-41 4z"/>
</g>
<path fill="#366f60" d="M0 164l100 27 131 24 84 2 112 18 104 6 26 7H0zM1200 147l-68 13-66 22-24 3-24 20-36 5-35 15-47 7-57 2-12 4h369z"/>
<g fill="#20564f">
<use href="#trees" transform="translate(1044 170) scale(.57)"/><use href="#trees" transform="translate(1100 129) scale(1.2)"/>
<use href="#trees" transform="translate(980 191) scale(.61)"/><use href="#trees" transform="translate(940 213) scale(.35)"/>
<path d="M1200 154l-41 13-67 10-46 27-36 8-44 16-22 4-7 7 263 2z"/>
</g>
<path fill="#102f37" d="M1200 205l-38 13-50 43-36 6-32 23-41 1-33 10-27-2-21 8-19 13-42 3-15 10-33-2-40 19h427z"/>
<path fill="#93a649" d="M1200 195l-42 22-42 40-39 10-25 16-35 6-22 2-18 6-35 3-18 8 50-6 45-8 63-3 48-28 70-14z"/>
<g fill="#112e30">
<use href="#trees" transform="translate(1085 198) scale(1.6)"/>
<use href="#trees" transform="translate(1157 143) scale(2.2)"/>
</g>
<!-- Lakeside torii -->
<g transform="translate(1030 167) rotate(-1)">
<path d="M-51 125l9-121h15l-7 121zm87 0L29 4h15l9 121z" fill="#c5371e"/>
<path d="M-51 125l9-121h5l-8 121zm87 0L29 4h5l9 121z" fill="#ff7940"/>
<path d="M-56 131l2-23h22v23zm91 0v-23h20l3 23zM-47 26l2-9h19v10zm74 1v-9h19l2 10z" fill="#301e24"/>
<path d="M-66 35h134v9H-66zm60-28H7v32H-6zM-74 0Q0 14 74 0l-4 13Q0 26-70 13z" fill="#e24421"/>
<path d="M-81-10Q0 4 81-10L76 2Q0 15-76 2z" fill="#171f2c"/>
<path d="M-81-12Q0 2 81-12M-66 35H68" stroke="#ffb165" fill="none" stroke-width="3"/>
<path d="M-7 20H8v16H-7z" fill="#241e1d" stroke="#f2ab50" stroke-width="1.5"/>
<path d="M-36 49q36 13 72 0" stroke="#ffc272" fill="none" stroke-width="1.6"/>
<path d="M-19 53v6l-3 5h5l2-10zm35 0v6l-3 5h5l2-10zM-2 55v6l-3 5h5l2-10z" fill="#fff7dd"/>
</g>
<path d="M0 0h704v350H0z" fill="url(#haze)"/>
<path d="M0 249l34 4 32 10 33-2 55 8 66 7 87 19 75 8 47 15 99 6 41 8 70 18H0z" fill="#82a477"/>
<g fill="#477e68">
<use href="#trees" transform="translate(-10 229) scale(1.25)"/>
<use href="#trees" transform="translate(91 249) scale(.95)"/>
<use href="#trees" transform="translate(173 263) scale(.85)"/>
<use href="#trees" transform="translate(288 291) scale(.6)"/>
<path d="M0 254l66 24 57-6 35 9 62 10 49 12 79 10 33 2 67 20 45 2 52 13H0z"/>
</g>
<g fill="#173f40">
<path d="M0 263l24 15 68 8 55 27 100 12 45 11 108 14H0z"/>
<use href="#trees" transform="translate(-9 234) scale(1.7)"/>
<use href="#crown" transform="translate(41 260) scale(1.5)"/>
<use href="#crown" transform="translate(90 286)"/>
<use href="#crown" transform="translate(148 310)"/>
<use href="#crown" transform="translate(263 336) scale(.7)"/>
</g>
<g fill="#112f32">
<path d="M1200 0v140l-26-63-34-28-24-7-40 21-52-6-6-6 58 3 36-19-63-3-36-20 11-6 27 17 67-4 50 23-14-42z"/>
<path d="M1200 86l-39-5-33 17-59-13 50 5 37-21 44 2z"/>
<use href="#crown" transform="translate(1004 54) scale(.84 .86)"/>
<use href="#crown" transform="translate(1069 42) scale(.83)"/>
<use href="#crown" transform="translate(1053 86) scale(.7)"/>
<use href="#crown" transform="translate(1100 83) scale(.65)"/>
<use href="#crown" transform="translate(1149 62) scale(1.1)"/>
<use href="#crown" transform="translate(1160 24) scale(1.6)"/>
<use href="#crown" transform="translate(1014 15) scale(1.45)"/>
<use href="#crown" transform="translate(1190 117) scale(.7)"/>
</g>
<path d="M476 103q11 0 17 8 3-12 14-15M523 102q8 0 11 5 3-8 12-10M443 124q6 1 9 5 3-7 10-8" stroke="#164758" stroke-width="2" fill="none"/>
<path d="M0 310l54-7 68 28 57 8 21 11H0z" fill="#102f37"/>
<rect width="1200" height="350" filter="url(#paper)" opacity=".39" style="mix-blend-mode:soft-light"/>
</svg>`

// Illustrated place markers are local SVG symbols, shared by every day's rows.
export const spots = `<svg width="0" height="0" aria-hidden="true" style="position:absolute">
<defs>
<symbol id="train" viewBox="0 0 100 70">
<rect width="100" height="70" fill="#b6dedc"/>
<path d="M0 40l28-15 11 5 30-20 31 16v30H0z" fill="#77a083"/>
<path d="M0 53h100v17H0z" fill="#b9b383"/>
<path d="M0 39l41-19 34 35-75 2z" fill="#d0653f"/>
<path d="M0 43l29-11v14L0 50z" fill="#23485b"/>
<path d="M2 42v8m9-13v14m11-21v19" stroke="#f6dcaa" stroke-width="3"/>
<path d="M8 70L39 53m57 17L55 53M0 23l100-17M17 16v32M79 6v42" stroke="#375464" stroke-width="2"/>
<rect x="28" y="14" width="43" height="45" rx="6" fill="#a63c2a"/>
<rect x="30" y="15" width="38" height="41" rx="5" fill="#e05a39"/>
<path d="M29 20h40v24H29z" fill="#faf0cd"/>
<path d="M33 24h14v14H33zm18 0h14v14H51zm-9-7h14v5H42zM36 55h27v6H36z" fill="#1b4358"/>
<path d="M33 34l7-10h5l-9 13zm18-2l6-8h5l-10 13z" fill="#7198aa"/>
<circle cx="36" cy="49" r="2.5" fill="#fff9bf"/><circle cx="62" cy="49" r="2.5" fill="#fff9bf"/>
<path d="M100 53L83 43l5 11-12-3 11 19h13zM0 54l11-5-3 9 8-3-6 15H0z" fill="#57844f"/>
</symbol>
<symbol id="temple" viewBox="0 0 100 70">
<rect width="100" height="70" fill="#ffe1b9"/>
<circle cx="74" cy="22" r="13" fill="#fa875a"/>
<path d="M0 50l23-13 13 4 22-6 20 6 22-7v36H0z" fill="#86a086"/>
<path d="M0 56l16-12 19 5 45-6 20 5v22H0z" fill="#46695d"/>
<path d="M30 68V31h7v37m20 0V31h7v37M22 30h51v6H22zM47 29v17M16 45h61" fill="#e15130" stroke="#c33523" stroke-width="3"/>
<path d="M14 23q34 7 66 0l-5 7q-28 5-56 0z" fill="#3a3438"/>
<path d="M23 70l15-15h18l17 15z" fill="#b7af84"/>
<path d="M0 15l18-3 15 6-24-2 6 12L0 20M100 26L80 37l8-8-11 2 23-10" fill="#643e3b"/>
<path d="M0 0h37q3 6-5 6c14 3 4 17-3 7q-15 8-15 0Q0 16 0 7M100 17Q86 6 82 23q-17 1-9 9l13-4 14-1z" fill="#ec998b"/>
<path d="M0 0h29q7 3-8 6Q13 14 9 9L0 11M100 10q-12-2-14 6-6-4-10 5l24 1" fill="#ffaeb0"/>
</symbol>
<symbol id="meal" viewBox="0 0 100 70">
<rect width="100" height="70" fill="#efca8e"/>
<ellipse cx="50" cy="57" rx="31" ry="7" fill="#c8935b"/>
<path d="M19 32q5 28 31 28t31-28z" fill="#326473"/>
<path d="M21 36q0 4 29 6t28-6" fill="none" stroke="#fff4da" stroke-width="4"/>
<ellipse cx="50" cy="31" rx="32" ry="13" fill="#fff4da"/>
<ellipse cx="50" cy="31" rx="28" ry="10" fill="#cf7837"/>
<path d="M27 33q10-10 15 0t16-2m-25 5q5-7 11 0t21-5m-27-4q9-9 16 0" stroke="#ffcd72" stroke-width="2" fill="none"/>
<path d="M56 30L85 5M61 32L92 8" stroke="#8c452b" stroke-width="3"/>
<path d="M53 32l-3-20 11-3 3 18z" fill="#295846"/>
<ellipse cx="37" cy="25" rx="10" ry="7" fill="#fff7d8"/>
<circle cx="37" cy="25" r="4.5" fill="#ff8c27"/>
<path d="M25 21q8-5 2-10m12 4q-4-5 0-9" fill="none" stroke="#fff4dc" stroke-width="2"/>
</symbol>
<symbol id="lake-view" viewBox="0 0 100 70">
<rect width="100" height="70" fill="#9fd5e5"/>
<circle cx="77" cy="17" r="10" fill="#fff4cc"/>
<use href="#snowpeak" transform="translate(-29 3) scale(.11 .16)"/>
<path d="M0 38l18-3 5 4 36 1 26-9 15 2v11H0z" fill="#497c6b"/>
<path d="M0 43h100v27H0z" fill="#54a8ba"/>
<path d="M0 46h64l-20 2H0zm32 12l48-2 20 2zM15 66l40-2 13 2z" fill="#b1e6dc"/>
<path d="M66 53l12-14v14z" fill="#fff7d9"/><path d="M80 53V41l9 12z" fill="#ea6740"/><path d="M63 55h28l-8 5H70z" fill="#295064"/>
<use href="#trees" transform="translate(0 26) scale(.43 .9)" fill="#1a6761"/>
<path d="M0 54l27 3 22 13H0z" fill="#71a257"/>
</symbol>
</defs></svg>`
