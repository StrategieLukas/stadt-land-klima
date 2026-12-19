<template>
  <svg viewBox="0 0 540 500" aria-hidden="true" class="block w-full">
    <defs>
      <pattern :id="dots" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(22)">
        <circle cx="2" cy="2" r="1.6" fill="#00394f" />
      </pattern>
      <pattern :id="hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
        <path d="M0 0V9" stroke="#fff9e9" stroke-width="4" />
      </pattern>
    </defs>
    <!-- Two offset impressions of the selected state. -->
    <path :d="outline" transform="translate(24 9)" :fill="'url(#' + dots + ')'" />
    <path :d="outline" transform="translate(12 -3)" fill="#afca0b" />
    <circle cx="332" cy="166" r="111" fill="#f39200" />
    <path d="M229 208A111 111 0 0 0 442 165Z" :fill="'url(#' + hatch + ')'" />
    <g fill="#006e94">
      <g
        v-for="(x, i) in [135, 195]"
        :key="x"
        :transform="'translate(' + x + ' ' + (118 + i * 39) + ') scale(' + (1 - i * 0.27) + ')'"
      >
        <path d="M-2 0L-6 202H6L2 0ZM0 0L-10-28L-5-94L3-30Z M0 0L25 7L77 50L17 23ZM0 0L-23 18L-86 36L-29 5Z" />
        <circle r="6" />
      </g>
    </g>
    <path d="M53 328Q160 184 310 267Q434 213 518 307L470 366L136 419Z" fill="#006e94" />
    <path d="M52 316Q193 235 337 319L491 279L452 336L96 390Z" :fill="'url(#' + dots + ')'" />
    <g fill="#00394f">
      <path
        d="M30 368L88 337V289L112 267L140 286V348L160 319V286L191 265L215 284V361L350 330V278L380 251L404 269V310L425 293V255L449 237L467 253V330L529 361L316 437Z"
      />
      <path d="M59 371L486 344L509 372L160 457L82 451L202 412Z" />
    </g>
    <path
      fill="#fff9e9"
      d="M99 294H108V312H99ZM118 294H127V312H118ZM179 295H187V315H179ZM196 295H204V315H196ZM439 265H447V284H439Z"
    />
    <g
      v-if="scene === 'council' || scene === 'poster' || scene === 'check'"
      :transform="scene === 'council' ? 'translate(-105 0) scale(1.27)' : 'translate(0 0)'"
    >
      <path fill="#fff9e9" d="M210 321V212L266 182V127H302V182L362 209V321Z" />
      <path
        d="M194 219L256 176H315L375 219ZM254 130L284 59L313 130ZM258 136H268V181H258ZM301 136H311V181H301ZM208 310H363V330H208Z"
        fill="#00394f"
      />
      <path d="M284 79V33L320 40L284 52" stroke="#00394f" stroke-width="4" fill="#f39200" />
      <circle cx="284" cy="155" r="13" fill="#006e94" />
      <path d="M284 144V155L292 160" fill="none" stroke="#fff9e9" stroke-width="3" />
      <path
        v-for="x in [220, 244, 268, 292, 316, 340]"
        :key="x"
        :transform="'translate(' + x + ' 0)'"
        d="M0 229H11V258H0ZM0 269H11V300H0Z"
        fill="#006e94"
      />
      <path d="M267 310V280A17 17 0 0 1 301 280V310Z" fill="#00394f" />
    </g>
    <g
      v-if="scene === 'bike' || scene === 'poster'"
      :transform="scene === 'bike' ? 'translate(-71 -170) scale(1.37)' : 'translate(0 0)'"
    >
      <g fill="none" stroke="#fff9e9" stroke-width="9">
        <circle cx="172" cy="373" r="53" />
        <circle cx="359" cy="373" r="53" />
        <path
          d="M172 373L217 296L246 373H172M246 373L316 294L217 296M359 373L304 265H343M217 296L209 278H183H227"
          stroke-linejoin="round"
        />
      </g>
      <path d="M241 377L299 304L232 263L210 276L262 310L218 366Z" fill="#f39200" />
      <path d="M197 262L240 221L270 247L237 283L215 286Z" fill="#00394f" />
      <path
        d="M202 271Q190 222 249 182Q263 176 277 199L303 246L335 254L331 269L281 262L253 228L220 278Z"
        fill="#16bae7"
      />
      <path d="M212 224L260 190L266 205L200 251Z" :fill="'url(#' + hatch + ')'" />
      <path d="M254 158Q286 142 288 172L285 194L266 192L252 181Z" fill="#fff9e9" />
      <path
        d="M289 166L261 170Q263 190 238 184L217 197L188 182Q208 188 230 166Q244 156 252 157Q277 129 289 166Z"
        fill="#00394f"
      />
    </g>
    <g
      v-if="scene === 'strategy' || scene === 'network' || scene === 'poster'"
      :transform="scene === 'poster' ? 'translate(232 194) scale(.55)' : 'translate(-33 4)'"
    >
      <path
        d="M185 455L201 309L234 267L242 232H285L282 269L321 291L382 224L407 243L349 359L323 361L342 444Z"
        fill="#fff9e9"
      />
      <path
        d="M192 456L199 306L237 270L273 286L286 266L331 298L369 252L403 275L349 369L322 359L342 441Z"
        fill="#f39200"
      />
      <path d="M226 196L277 174L292 210L304 223L292 226L285 252L250 246L226 221Z" fill="#fff9e9" />
      <path
        d="M295 189L254 210L258 227L241 217L241 245Q178 254 191 210Q177 167 225 164Q269 129 295 189Z"
        fill="#00394f"
      />
      <path d="M202 329L246 360L320 232L353 250L283 407L240 419L186 385Z" fill="#006e94" />
      <path d="M311 223L355 232L342 256L310 246ZM380 233L375 201L389 177L406 199L408 239Z" fill="#fff9e9" />
      <path d="M296 202L334 191L434 103L465 211L346 222L306 237Z" fill="#00394f" />
      <path d="M350 191L425 127L445 199L358 213Z" fill="#16bae7" />
      <path d="M462 141L518 95M476 166L552 155M477 189L532 209" stroke="#00394f" stroke-width="10" />
      <path d="M294 316L314 417L331 429L319 348Z" :fill="'url(#' + dots + ')'" />
    </g>
    <g v-if="scene === 'network'">
      <g
        v-for="(x, i) in [71, 155, 378, 450]"
        :key="x"
        :transform="'translate(' + x + ' ' + (310 + (i % 2) * 34) + ')'"
      >
        <circle r="29" :fill="i % 2 ? '#fff9e9' : '#f39200'" />
        <path d="M-37 84L-35 42Q-3 10 34 39L52 95L-59 110Z" :fill="i % 2 ? '#afca0b' : '#16bae7'" />
        <path d="M-35-9Q-14-55 27-21L34 2L8-10L-30 6Z" fill="#00394f" />
      </g>
    </g>
    <g v-if="scene === 'check'" transform="rotate(-16 270 270)">
      <path d="M145 196H375V452H145Z" fill="#00394f" />
      <path d="M159 208H361V438H159Z" fill="#fff9e9" />
      <path d="M219 175H298V219H219Z" fill="#006e94" />
      <path
        v-for="y in [252, 315, 378]"
        :key="y"
        :transform="'translate(186 ' + y + ')'"
        d="M0 0L15 16L47-18M64 0H147"
        stroke="#3f8342"
        stroke-width="13"
        fill="none"
      />
    </g>
    <path d="M74 475L432 429L477 449L196 486Z" :fill="'url(#' + dots + ')'" />
  </svg>
</template>
<script setup lang="ts">
import { campaignGeometry } from "~/utils/campaignGeometry";
const props = defineProps<{ scene: string; region: string }>();
const outline = computed(() => campaignGeometry(props.region)?.path);
const dots = useId();
const hatch = useId();
</script>
