<template>
  <svg viewBox="0 0 160 130" aria-hidden="true" class="personal-design-art">
    <defs>
      <linearGradient :id="gradient" x2="0" y2="1">
        <stop :stop-color="lunar ? '#17253f' : '#f7f0dc'" />
        <stop offset="1" :stop-color="lunar ? '#536579' : '#dbe6d1'" />
      </linearGradient>
    </defs>
    <rect v-if="!map" width="160" height="130" rx="12" :fill="`url(#${gradient})`" />
    <ellipse v-if="!map" cx="80" cy="114" rx="69" ry="10" fill="#bac7af" />
    <path d="M19 108 80 95 142 108 80 125Z" :fill="walls" stroke="#91785e" />
    <g
      v-if="!timeless && !lunar && !mineral && level >= 4"
      fill="#ddd1b5"
      stroke="#91785e"
      stroke-width="2"
    >
      <path d="M12 112V44h8v68M38 112V44h8v68M114 112V44h8v68M140 112V44h8v68M8 38h144v8H8Z" />
      <path d="M8 36h144" stroke="#cc954f" stroke-width="4" />
    </g>
    <g
      v-if="!timeless && !lunar && !mineral && level >= 2"
      :fill="option.colour"
      stroke="#655343"
      stroke-width="2"
    >
      <path d="M9 110V82h26v28M125 110V82h26v28M6 78h32v5H6ZM122 78h32v5h-32Z" />
    </g>
    <image
      v-if="timeless"
      :href="`/art/monuments/${choice}.png`"
      x="7"
      y="-5"
      width="146"
      height="126"
      preserveAspectRatio="xMidYMid meet"
    />
    <g
      v-else
      :transform="`translate(80 112) scale(${0.76 + level * 0.048}) translate(-80 -112)`"
      :class="{ 'landmark-active': active }"
      :fill="option.colour"
      :stroke="trim"
      stroke-width="1.5"
      stroke-linejoin="round"
    >
      <template v-if="form === 'moonstone-fountain'">
        <path d="M25 106v-9h110v9ZM43 83v-8h74v8ZM60 61v-7h40v7Z" fill="#aaa79f" />
        <ellipse cx="80" cy="96" rx="54" ry="8" />
        <ellipse cx="80" cy="74" rx="36" ry="6" />
        <path d="m80 22 9 18-9 16-9-16Z" />
        <path d="M48 87V61m64 26V61" stroke="#a6cfdf" stroke-width="3" />
      </template>
      <template v-else-if="form === 'homeward-obelisk'">
        <path d="M63 108 57 37 80 9l23 28-6 71Z" />
        <path d="M80 9v99" stroke="#e5e8e7" />
        <ellipse
          cx="80"
          cy="66"
          rx="43"
          ry="15"
          fill="none"
          stroke="#b8a4d8"
          stroke-width="5"
          transform="rotate(-25 80 66)"
        />
      </template>
      <template v-else-if="form === 'lunar-pavilion'">
        <path d="M38 108V58h8v50Zm76 0V58h8v50ZM54 99V54h7v45Zm45 0V54h7v45Z" />
        <path d="m22 58 58-43 58 43Z" fill="#b8a4d8" />
        <path d="m80 15-20 43h40Z" />
        <path d="m80 70 10 17-10 20-10-20Z" />
      </template>
      <template v-else-if="form === 'moonstone-henge'">
        <g fill="#aaa79f">
          <path d="M25 103V46h15v57Zm35-12V28h15v63Zm38 0V28h15v63Zm22 12V46h15v57Z" />
          <path d="M20 40h25v10H20ZM55 22h63v12H55ZM115 40h25v10h-25Z" />
        </g>
        <path d="m80 73 10 17-10 19-10-19Z" />
        <path d="m27 39 6-16 6 16Zm96 0 6-16 6 16Z" />
      </template>
      <template v-else-if="form === 'earthlight-spire'">
        <path d="M59 110 40 40 56 12l19 26 1 72Z" fill="#b8a4d8" />
        <path d="m84 110 1-72 19-26 16 28-19 70Z" />
        <path d="m27 108 4-22 6 22Zm94 0 6-22 4 22Z" />
        <path d="M56 12l12 98M104 12l-12 98" stroke="#e5e8e7" />
      </template>
      <template v-else-if="form === 'crater-amphitheatre'">
        <g fill="none" stroke="#aaa79f" stroke-width="10">
          <path d="M23 92a57 45 0 1 1 114 0M37 92a43 32 0 1 1 86 0M51 92a29 20 0 1 1 58 0" />
        </g>
        <ellipse cx="80" cy="98" rx="25" ry="8" fill="#b8a4d8" />
        <path d="m80 65 9 16-9 17-9-17Z" />
      </template>
      <template v-else-if="form === 'footprints'">
        <ellipse cx="80" cy="105" rx="48" ry="10" fill="#aaa79f" />
        <path d="M51 99v-7h7v7Zm15-9v-7h7v7Zm-15-9v-7h7v7Z" fill="#657481" />
        <template v-if="crest">
          <path d="M93 99V42h26" fill="none" stroke="#655343" stroke-width="3" />
          <TownCrest :crest="crest" x="95" y="44" width="23" height="28" />
        </template>
        <path v-else d="M93 99V42m0 0h26v18H93" stroke="#eacb80" stroke-width="3" />
        <path
          d="M32 105V80a48 52 0 0 1 96 0v25Z"
          fill="#a4dbea"
          fill-opacity=".28"
          stroke="#e5e8e7"
          stroke-width="3"
        />
        <path d="M80 28Q50 45 51 108M80 28q30 17 29 80" fill="none" stroke="#e5e8e7" />
        <circle class="landmark-glint" cx="80" cy="23" r="4" fill="#eacb80" />
      </template>
      <template v-else-if="form === 'earthrise'">
        <path
          d="M35 110V59a45 36 0 0 1 90 0v51h-13V59a32 23 0 0 0-64 0v51Z"
          fill="#aaa79f"
          stroke="#e5e8e7"
          stroke-width="3"
        />
        <path d="m29 53 8-24 9 24-8 16Zm86 0 8-24 9 24-8 16Z" />
        <circle cx="80" cy="65" r="14" fill="#4f8fc7" />
        <path d="m73 57 9-2 4 6-7 3-4 7-6-6Z" fill="#89b799" stroke="none" />
        <path d="M64 110v-7h32v7" fill="#eacb80" />
      </template>
      <template v-else-if="form === 'orchard-dome'">
        <path d="M34 110V96h92v14Z" fill="#e5e8e7" stroke="#657481" stroke-width="2" />
        <path d="M70 96h20v14H70Z" fill="#657481" />
        <g fill="#8a6a4a">
          <path d="M58 96V72h4v24Zm40 0V66h4v30Z" />
          <path v-if="level >= 3" d="M78 96V58h4v38Z" />
        </g>
        <g :fill="option.colour">
          <circle cx="60" cy="66" r="13" />
          <circle cx="100" cy="60" r="14" />
          <circle v-if="level >= 3" cx="80" cy="50" r="14" />
        </g>
        <g v-if="level >= 2" fill="#eacb80">
          <circle cx="55" cy="70" r="3" />
          <circle cx="105" cy="64" r="3" />
          <circle v-if="level >= 4" cx="86" cy="54" r="3" />
        </g>
        <path
          d="M34 96V78a46 50 0 0 1 92 0v18Z"
          fill="#a4dbea"
          fill-opacity=".28"
          stroke="#e5e8e7"
          stroke-width="3"
        />
        <path d="M80 28Q52 44 52 96M80 28q28 16 28 68" fill="none" stroke="#e5e8e7" />
        <circle v-if="level >= 5" class="landmark-glint" cx="80" cy="22" r="5" fill="#eacb80" />
      </template>
      <template v-else-if="form === 'crystal-nursery'">
        <path d="M36 110V96h88v14Z" fill="#e5e8e7" stroke="#657481" stroke-width="2" />
        <path d="M70 96h20v14H70Z" fill="#657481" />
        <g :fill="option.colour" stroke="#e5e8e7">
          <path d="m54 96 5-22 5 22Zm42 0 6-28 6 28Z" />
          <path v-if="level >= 2" d="m70 96 5-34 5 34Z" />
          <path v-if="level >= 3" d="m84 96 4-22 4 22Z" fill="#a6cfdf" />
          <path v-if="level >= 4" d="m44 96 4-16 4 16Zm66 0 4-14 4 14Z" fill="#a6cfdf" />
        </g>
        <path
          d="M38 96 72 34h16l34 62M56 96l18-62m30 62L86 34"
          fill="none"
          stroke="#657481"
          stroke-width="3"
        />
        <path d="m74 31 6-16 6 16Z" :fill="level >= 5 ? option.colour : '#e5e8e7'" />
      </template>
      <template v-else-if="form === 'bakehouse'">
        <path d="M38 110V78h84v32Z" fill="#e5e8e7" stroke="#657481" stroke-width="2" />
        <path d="M38 78a42 26 0 0 1 84 0Z" :fill="option.colour" stroke="#655343" />
        <path d="M70 110V90h20v20Z" fill="#657481" />
        <path d="M98 62V36h9v26Z" fill="#657481" />
        <circle class="landmark-glint" cx="102.5" cy="28" r="5" fill="#eacb80" />
        <g v-if="level >= 2" fill="#e5e8e7" stroke="#657481">
          <ellipse cx="24" cy="104" rx="9" ry="3" />
          <ellipse cx="136" cy="104" rx="9" ry="3" />
        </g>
        <path v-if="level >= 3" d="M62 88h36v-5H62Z" :fill="option.colour" />
        <g v-if="level >= 4" fill="#eacb80">
          <ellipse cx="24" cy="101" rx="5" ry="2" />
          <ellipse cx="136" cy="101" rx="5" ry="2" />
        </g>
        <g v-if="level >= 5">
          <ellipse cx="66" cy="50" rx="17" ry="6" fill="#eacb80" stroke="#8a6a4a" />
          <path d="M49 50v4a17 6 0 0 0 34 0v-4" fill="#d99a5b" stroke="#8a6a4a" />
        </g>
      </template>
      <template v-else-if="form === 'story-hall'">
        <path d="M34 110V72h92v38Z" fill="#f4ead5" stroke="#655343" stroke-width="2" />
        <path d="M28 74 80 44l52 30Z" :fill="option.colour" stroke="#655343" stroke-width="2" />
        <path d="M70 110V86h20v24Z" fill="#655343" />
        <path d="M44 72v38m72-38v38" stroke="#8a6a4a" stroke-width="3" />
        <g v-if="level >= 2" fill="#edc66e">
          <path d="M50 84h12v12H50Zm48 0h12v12H98Z" />
        </g>
        <template v-if="level >= 3">
          <path d="M72 44V28h16v16Z" fill="#f4ead5" stroke="#655343" />
          <path d="m68 28 12-10 12 10Z" :fill="option.colour" />
          <circle class="landmark-glint" cx="80" cy="36" r="4" fill="#edc66e" />
        </template>
        <path v-if="level >= 4" d="M36 110h14v-5H36Zm74 0h14v-5h-14Z" fill="#8a6a4a" />
        <path v-if="level >= 5" d="M62 70h36v8H62Z" fill="#edc66e" />
      </template>
      <template v-else-if="form === 'bandstand'">
        <path d="M30 110v-8h100v8Z" fill="#f4ead5" stroke="#655343" stroke-width="2" />
        <path d="M38 102V62m28 40V62m28 40V62m28 40V62" stroke="#f4ead5" stroke-width="5" />
        <path d="M26 64 80 28l54 36Z" :fill="option.colour" stroke="#655343" stroke-width="2" />
        <g v-if="level >= 2" fill="#edc66e">
          <circle cx="38" cy="70" r="3.5" />
          <circle cx="122" cy="70" r="3.5" />
        </g>
        <template v-if="level >= 3">
          <path d="M72 102V88h16v14Z" fill="#655343" />
          <path class="landmark-glint" d="M70 24h20v3H70Z" fill="#edc66e" />
        </template>
        <path v-if="level >= 4" d="m96 82 12-8v18Z" fill="#edc66e" />
        <g v-if="level >= 5" fill="#edc66e">
          <circle cx="16" cy="84" r="4" />
          <circle cx="144" cy="84" r="4" />
        </g>
      </template>
      <template v-else-if="form === 'wild-meadow'">
        <ellipse cx="80" cy="104" rx="60" ry="10" :fill="option.colour" />
        <path d="M58 104V66m44 38V58" stroke="#8a6a4a" stroke-width="5" />
        <circle cx="58" cy="56" r="15" fill="#6f9a4d" />
        <circle v-if="level >= 2" cx="102" cy="46" r="17" :fill="option.colour" />
        <g fill="#e6a9b5">
          <circle cx="44" cy="106" r="3" />
          <circle cx="74" cy="110" r="3" />
          <circle v-if="level >= 2" cx="110" cy="108" r="3" />
          <circle v-if="level >= 3" cx="92" cy="100" r="3" />
        </g>
        <ellipse
          v-if="level >= 3"
          class="landmark-glint"
          cx="118"
          cy="104"
          rx="10"
          ry="3"
          fill="#8cc4d8"
        />
        <path
          v-if="level >= 4"
          d="M80 104V76h8v28Zm-4-28 8-8 8 8Z"
          fill="#f4ead5"
          stroke="#8a6a4a"
        />
        <path
          v-if="level >= 5"
          d="M24 110V96h6v14m100 0V96h6v14M24 98h112"
          fill="none"
          stroke="#8a6a4a"
          stroke-width="3"
        />
      </template>
      <template v-else-if="form === 'seedling-grove'">
        <ellipse cx="80" cy="104" rx="58" ry="10" fill="#6f9a4d" />
        <g fill="#8a6a4a">
          <path d="M40 108h24v-6H40Zm30 0h24v-6H70Z" />
          <path v-if="level >= 2" d="M100 108h24v-6h-24Z" />
        </g>
        <path
          d="M46 102v-6m10 6v-8m20 8v-6m10 6v-8"
          stroke="#8a6a4a"
          stroke-width="1.5"
          fill="none"
        />
        <g :fill="option.colour" stroke="none">
          <circle cx="46" cy="94" r="4" />
          <circle cx="56" cy="92" r="5" />
          <circle cx="76" cy="94" r="4" />
          <circle cx="86" cy="92" r="5" />
          <template v-if="level >= 2">
            <circle cx="106" cy="94" r="4" />
            <circle cx="116" cy="92" r="5" />
          </template>
        </g>
        <g v-if="level >= 3">
          <path d="M34 108V80m92 28V80" stroke="#8a6a4a" stroke-width="2.5" fill="none" />
          <circle class="landmark-glint" cx="34" cy="78" r="3.5" fill="#edc66e" />
          <circle class="landmark-glint" cx="126" cy="78" r="3.5" fill="#edc66e" />
        </g>
        <path
          v-if="level >= 4"
          d="M64 86h32V74H64Z"
          fill="#8cc4d8"
          fill-opacity=".6"
          stroke="#f4ead5"
        />
        <g v-if="level >= 5">
          <path d="M102 82h22V70h-22Z" fill="#8a6a4a" />
          <path d="M102 76h22" stroke="#edc66e" stroke-width="2" />
          <circle cx="108" cy="64" r="4.5" :fill="option.colour" />
          <circle cx="118" cy="62" r="5" :fill="option.colour" />
        </g>
      </template>
      <template v-else-if="form === 'lantern-orchard'">
        <ellipse cx="80" cy="104" rx="58" ry="10" fill="#86a85a" />
        <path d="M56 104V70m48 34V64" stroke="#8a6a4a" stroke-width="4" />
        <circle cx="56" cy="60" r="14" fill="#5f8a4a" />
        <circle cx="104" cy="54" r="15" fill="#6f9a4d" />
        <template v-if="level >= 2">
          <path d="M80 104V60" stroke="#8a6a4a" stroke-width="4" />
          <circle cx="80" cy="48" r="14" fill="#5f8a4a" />
        </template>
        <g :fill="option.colour" stroke="#655343" stroke-width="1">
          <path d="M62 70h6v8h-6Zm48-6h6v8h-6Z" />
          <path v-if="level >= 2" d="M86 58h6v8h-6Z" />
        </g>
        <g v-if="level >= 3">
          <path d="M60 66q20 16 44-4" fill="none" stroke="#655343" stroke-width="1" />
          <g class="landmark-glint" fill="#f2b65a" stroke="none">
            <circle cx="68" cy="72" r="2.5" />
            <circle cx="80" cy="74" r="2.5" />
            <circle cx="92" cy="70" r="2.5" />
          </g>
        </g>
        <g v-if="level >= 4">
          <path
            d="m38 104 8-36m4 36 8-36M41 94h12m-10-10h12m-10-10h12"
            stroke="#8a6a4a"
            stroke-width="2"
            fill="none"
          />
          <path d="M112 106h14l-2 6h-10Z" fill="#8a6a4a" />
          <circle cx="116" cy="104" r="2.5" fill="#e98a4a" stroke="none" />
          <circle cx="122" cy="104" r="2.5" fill="#e98a4a" stroke="none" />
        </g>
        <g v-if="level >= 5">
          <path d="M66 114V90q14-12 28 0v24" fill="none" stroke="#8a6a4a" stroke-width="3" />
          <g class="landmark-glint" fill="#f2b65a" stroke="none">
            <circle cx="70" cy="91" r="3" />
            <circle cx="80" cy="85" r="3" />
            <circle cx="90" cy="91" r="3" />
          </g>
        </g>
      </template>
      <template v-else-if="form === 'story-tree'">
        <ellipse cx="80" cy="104" rx="58" ry="10" fill="#86a85a" />
        <path d="M72 104q-10 2-16 6m32-6q10 2 16 6" stroke="#8a6a4a" stroke-width="3" fill="none" />
        <path d="M72 104q4-24 2-44h12q-2 20 2 44Z" fill="#8a6a4a" stroke="#655343" />
        <circle cx="80" cy="48" r="24" fill="#6f9a4d" />
        <template v-if="level >= 2">
          <circle cx="56" cy="58" r="15" :fill="option.colour" />
          <circle cx="104" cy="58" r="15" :fill="option.colour" />
          <path d="M44 110h16v-3H44Zm56 0h16v-3h-16Z" fill="#8a6a4a" />
        </template>
        <template v-if="level >= 3">
          <circle cx="80" cy="30" r="14" fill="#6f9a4d" />
          <path d="M100 68v20m10-20v20" stroke="#655343" stroke-width="1" />
          <path d="M98 88h14v3H98Z" fill="#8a6a4a" />
        </template>
        <g v-if="level >= 4">
          <path d="M54 114v-6h10v6Z" fill="#8a6a4a" />
          <path d="M46 114V90" stroke="#655343" stroke-width="2" />
          <path class="landmark-glint" d="M43 84h6v7h-6Z" fill="#f2b65a" />
        </g>
        <g v-if="level >= 5" class="landmark-glint" fill="#edc66e" stroke="none">
          <circle cx="66" cy="38" r="3" />
          <circle cx="94" cy="36" r="3" />
          <circle cx="80" cy="20" r="3" />
          <circle cx="54" cy="54" r="3" />
          <circle cx="106" cy="54" r="3" />
        </g>
      </template>
      <template v-else-if="form === 'lamplit-library'">
        <path d="M34 110V96h92v14Z" fill="#e5e8e7" stroke="#657481" stroke-width="2" />
        <path d="M46 96V66h68v30Z" fill="#e5e8e7" stroke="#657481" stroke-width="2" />
        <path d="M70 96h20v14H70Z" fill="#657481" />
        <path d="M44 66a36 26 0 0 1 72 0Z" :fill="option.colour" stroke="#657481" />
        <g fill="#eacb80" stroke="none">
          <path d="M52 74h8v10h-8Zm48 0h8v10h-8Z" />
          <path v-if="level >= 2" d="M64 74h8v10h-8Zm24 0h8v10h-8Z" />
          <path v-if="level >= 4" d="M76 72h8v10h-8Z" />
        </g>
        <template v-if="level >= 2">
          <path d="M18 110V92h16v18Zm108 0V92h16v18Z" fill="#e5e8e7" stroke="#657481" />
          <path d="M16 92h20v-4H16Zm108 0h20v-4h-20Z" :fill="option.colour" />
        </template>
        <template v-if="level >= 3">
          <path d="M77 40h6v-8h-6Z" fill="#657481" />
          <circle class="landmark-glint" cx="80" cy="28" r="5" fill="#eacb80" />
        </template>
        <path v-if="level >= 4" d="M38 118h16v-3H38Zm68 0h16v-3h-16Z" fill="#657481" />
        <path
          v-if="level >= 5"
          d="m64 20 16 4 16-4v10l-16 4-16-4Z"
          fill="#eacb80"
          stroke="#8a6a4a"
        />
      </template>
      <template v-else-if="form === 'little-planetarium'">
        <path d="M34 110V96h92v14Z" fill="#e5e8e7" stroke="#657481" stroke-width="2" />
        <path d="M38 96v-6h84v6Z" fill="#e5e8e7" stroke="#657481" />
        <path
          d="M40 90a40 40 0 0 1 80 0Z"
          :fill="option.colour"
          stroke="#657481"
          stroke-width="2"
        />
        <path d="M70 96h20v14H70Z" fill="#657481" />
        <g fill="#eacb80" stroke="none">
          <circle cx="62" cy="74" r="2" />
          <circle cx="84" cy="62" r="2" />
          <circle cx="100" cy="78" r="2" />
          <template v-if="level >= 2">
            <circle cx="72" cy="60" r="1.6" />
            <circle cx="94" cy="68" r="1.6" />
          </template>
          <template v-if="level >= 3">
            <circle cx="54" cy="84" r="1.6" />
            <circle cx="108" cy="86" r="1.6" />
          </template>
          <circle v-if="level >= 4" cx="78" cy="78" r="1.6" />
        </g>
        <template v-if="level >= 2">
          <path d="M132 110V86" stroke="#657481" stroke-width="2" />
          <path d="m124 84 16-8 3 5-16 8Z" fill="#e5e8e7" stroke="#657481" />
        </template>
        <template v-if="level >= 3">
          <path d="M80 50V42h12" fill="none" stroke="#eacb80" stroke-width="1.5" />
          <circle class="landmark-glint" cx="80" cy="42" r="5" fill="#4f8fc7" />
          <circle cx="92" cy="42" r="2.5" fill="#e5e8e7" />
        </template>
        <template v-if="level >= 4">
          <path d="M24 116v-8m112 8v-8" stroke="#657481" stroke-width="1.5" />
          <circle cx="24" cy="106" r="3" fill="#a4dbea" />
          <circle cx="136" cy="106" r="3" fill="#a4dbea" />
        </template>
        <ellipse
          v-if="level >= 5"
          cx="80"
          cy="42"
          rx="18"
          ry="5"
          fill="none"
          stroke="#eacb80"
          stroke-width="2"
        />
      </template>
      <template v-else-if="form === 'earthview-studio'">
        <path d="M34 110V96h92v14Z" fill="#e5e8e7" stroke="#657481" stroke-width="2" />
        <path d="M44 96V68h72v28Z" fill="#e5e8e7" stroke="#657481" stroke-width="2" />
        <path d="M50 94V72h60v22" fill="#a4dbea" fill-opacity=".4" stroke="#e5e8e7" />
        <path d="M70 96h20v14H70Z" fill="#657481" />
        <path d="m40 70 80-8v-5l-80 8Z" :fill="option.colour" stroke="#657481" />
        <template v-if="level >= 2">
          <path
            d="m26 114 6-20 6 20m84 0 6-20 6 20"
            stroke="#8a6a4a"
            stroke-width="2"
            fill="none"
          />
          <path d="M25 98h14V87H25Zm96 0h14V87h-14Z" fill="#e5e8e7" stroke="#657481" />
          <circle cx="32" cy="92.5" r="3" fill="#4f8fc7" stroke="none" />
          <circle cx="128" cy="92.5" r="3" fill="#4f8fc7" stroke="none" />
        </template>
        <template v-if="level >= 3">
          <path d="M100 60V46" stroke="#657481" stroke-width="2" />
          <ellipse class="landmark-glint" cx="100" cy="43" rx="8" ry="5" :fill="option.colour" />
        </template>
        <template v-if="level >= 4">
          <path d="M140 114v-10h10v10Z" fill="#657481" />
          <circle cx="145" cy="98" r="6" :fill="option.colour" />
        </template>
        <template v-if="level >= 5">
          <circle cx="64" cy="48" r="12" fill="#4f8fc7" stroke="#e5e8e7" />
          <path d="M57 44q6-4 10 2t7 3" fill="none" stroke="#e5e8e7" stroke-width="2.5" />
        </template>
      </template>
      <template v-else-if="form === 'crew-canteen'">
        <path d="M34 110V96h92v14Z" fill="#e5e8e7" stroke="#657481" stroke-width="2" />
        <path d="M36 96V74h88v22Z" fill="#e5e8e7" stroke="#657481" stroke-width="2" />
        <path d="M36 74q44-24 88 0Z" :fill="option.colour" stroke="#657481" />
        <path d="M70 96h20v14H70Z" fill="#657481" />
        <path d="M50 66V46h8v20Z" fill="#657481" />
        <circle class="landmark-glint" cx="54" cy="40" r="5" fill="#e5e8e7" />
        <g v-if="level >= 2" fill="#e5e8e7" stroke="#657481">
          <ellipse cx="22" cy="104" rx="9" ry="3" />
          <ellipse cx="138" cy="104" rx="9" ry="3" />
        </g>
        <path v-if="level >= 3" d="M96 92V80h6v12Z" :fill="option.colour" stroke="#657481" />
        <template v-if="level >= 4">
          <path d="M4 118v-8h22v8Z" fill="#e5e8e7" stroke="#657481" />
          <circle cx="9" cy="119" r="3" fill="#657481" />
          <circle cx="21" cy="119" r="3" fill="#657481" />
        </template>
        <template v-if="level >= 5">
          <path d="M90 64V52h20v12Z" fill="#eacb80" stroke="#8a6a4a" />
          <path class="landmark-glint" d="M88 52h24v-3H88Z" fill="#657481" />
        </template>
      </template>
      <template v-else-if="form === 'mapmakers-hall'">
        <path d="M34 110V96h92v14Z" fill="#e5e8e7" stroke="#657481" stroke-width="2" />
        <path d="M38 96V82h84v14Z" fill="#e5e8e7" stroke="#657481" stroke-width="2" />
        <path d="M70 96h20v14H70Z" fill="#657481" />
        <path d="M42 82h76" stroke="#4c5566" stroke-width="3" />
        <path d="M52 80q14-6 28-2t26-2" fill="none" :stroke="option.colour" stroke-width="2" />
        <path
          v-if="level >= 2"
          d="m60 78 20-8 18 6"
          fill="none"
          stroke="#eacb80"
          stroke-width="2"
        />
        <path
          d="M38 82a42 40 0 0 1 84 0"
          fill="#a4dbea"
          fill-opacity=".28"
          stroke="#e5e8e7"
          stroke-width="3"
        />
        <template v-if="level >= 2">
          <path d="M22 110V80m116 30V80" stroke="#657481" stroke-width="2" />
          <path d="M22 80h10v6H22Z" :fill="option.colour" />
          <path d="M138 80h10v6h-10Z" fill="#eacb80" />
        </template>
        <circle v-if="level >= 3" cx="80" cy="34" r="8" fill="#e5e8e7" stroke="#657481" />
        <template v-if="level >= 4">
          <path d="M146 110V62" stroke="#657481" stroke-width="2" />
          <path d="M138 58q8 10 18 0Z" fill="#e5e8e7" stroke="#657481" />
        </template>
        <path
          v-if="level >= 5"
          class="landmark-glint"
          d="m80 12 3 8 8 3-8 3-3 8-3-8-8-3 8-3Z"
          fill="#eacb80"
        />
      </template>
      <template v-else-if="form === 'rover-track'">
        <ellipse
          cx="80"
          cy="104"
          rx="62"
          ry="14"
          fill="#e5e8e7"
          stroke="#657481"
          stroke-width="2"
        />
        <ellipse cx="80" cy="104" rx="50" ry="10" fill="none" stroke="#4c5566" stroke-width="6" />
        <ellipse cx="80" cy="104" rx="38" ry="6" :fill="option.colour" stroke="none" />
        <g fill="#e5e8e7" stroke="#657481">
          <path v-if="level >= 2" d="M44 88V78h72v10Z" />
          <path v-if="level >= 3" d="M50 78v-8h60v8Z" />
          <path v-if="level >= 4" d="M56 70v-8h48v8Z" />
        </g>
        <path d="M30 106h12v-5H30Z" :fill="option.colour" stroke="#657481" />
        <path v-if="level >= 3" d="M116 98h12v-5h-12Z" fill="#eacb80" stroke="#657481" />
        <path v-if="level >= 5" d="M98 118h12v-5H98Z" :fill="option.colour" stroke="#657481" />
        <template v-if="level >= 4">
          <path d="M66 120V100m24 20V100" stroke="#657481" stroke-width="2" />
          <path d="M66 100h24v-5H66Z" fill="#4c5566" />
          <path d="M66 100h6v-5h-6Zm12 0h6v-5h-6Z" fill="#e5e8e7" stroke="none" />
        </template>
        <template v-if="level >= 5">
          <path d="m76 104-2-10h12l-2 10Z" fill="#eacb80" />
          <circle class="landmark-glint" cx="80" cy="90" r="3" fill="#eacb80" />
        </template>
      </template>
      <template v-else-if="form === 'orbital-beacon'">
        <path d="M77 110V60h6v50Z" fill="#657481" />
        <g class="landmark-orbits" fill="none" stroke-width="5">
          <ellipse cx="80" cy="54" rx="44" ry="20" transform="rotate(-34 80 54)" />
          <ellipse cx="80" cy="54" rx="44" ry="20" transform="rotate(34 80 54)" stroke="#eacb80" />
        </g>
        <circle cx="80" cy="54" r="10" fill="#e5e8e7" />
        <circle cx="118" cy="34" r="5" />
        <path d="m75 19 5-17 5 17Z" fill="#eacb80" />
      </template>
      <template v-else-if="form === 'silverbough-grove'">
        <!-- Saplings behind, the elder tree, then the arbour and benches in front. -->
        <path
          d="M24 108 44 98h72l20 10-20 10H44Z"
          fill="#aaa79f"
          stroke="#657481"
          stroke-width="1"
        />
        <g v-if="level >= 4" fill="none" stroke="#e5e8e7" stroke-width="2.5">
          <path d="M60 100V70m0 10-8-8m8 4 8-8M100 100V70m0 10 8-8m-8 4-8-8" />
          <circle cx="60" cy="66" r="7" fill="#e5e8e7" stroke="none" />
          <circle cx="100" cy="66" r="7" fill="#e5e8e7" stroke="none" />
        </g>
        <g v-if="level >= 2" stroke="#e5e8e7" stroke-width="3" fill="none">
          <path d="M40 106V66m0 14-11-11m11 5 11-11M120 106V66m0 14 11-11m-11 5-11-11" />
          <circle cx="40" cy="61" r="9" fill="#e5e8e7" stroke="none" />
          <circle cx="120" cy="61" r="9" fill="#e5e8e7" stroke="none" />
          <g stroke="none">
            <circle cx="29" cy="72" r="3" :fill="option.colour" />
            <circle cx="51" cy="72" r="3" fill="#b8a4d8" />
            <circle cx="131" cy="72" r="3" :fill="option.colour" />
            <circle cx="109" cy="72" r="3" fill="#b8a4d8" />
          </g>
        </g>
        <path d="M70 106h20l-2-8H72Z" fill="#aaa79f" stroke="#657481" stroke-width="1" />
        <g fill="none" stroke="#e5e8e7" stroke-linecap="round">
          <path :d="`M80 100V${100 - grove}`" stroke-width="5" />
          <path
            :d="`M80 ${100 - grove * 0.62}l-24-${grove * 0.3}M80 ${100 - grove * 0.62}l24-${grove * 0.3}M80 ${100 - grove * 0.62}l-11-${grove * 0.36}M80 ${100 - grove * 0.62}l11-${grove * 0.36}`"
            stroke-width="2.5"
          />
          <path
            v-if="level >= 3"
            :d="`M80 ${100 - grove * 0.5}l-30-${grove * 0.14}M80 ${100 - grove * 0.5}l30-${grove * 0.14}`"
            stroke-width="2.5"
          />
        </g>
        <ellipse :cx="80" :cy="96 - grove" rx="15" ry="10" fill="#e5e8e7" stroke="none" />
        <g class="landmark-glint" stroke="#657481" stroke-width="0.8">
          <circle cx="56" :cy="104 - grove * 0.92" r="4" :fill="option.colour" />
          <circle cx="104" :cy="104 - grove * 0.92" r="4" fill="#b8a4d8" />
          <circle cx="69" :cy="104 - grove * 0.98" r="3.5" fill="#b8a4d8" />
          <circle cx="91" :cy="104 - grove * 0.98" r="3.5" :fill="option.colour" />
          <template v-if="level >= 3">
            <circle cx="50" :cy="104 - grove * 0.64" r="3.5" :fill="option.colour" />
            <circle cx="110" :cy="104 - grove * 0.64" r="3.5" fill="#b8a4d8" />
          </template>
        </g>
        <g v-if="level >= 3" stroke="none">
          <path d="M46 112h16v-3H46ZM98 112h16v-3H98Z" fill="#e5e8e7" />
          <path d="M48 115v-3h3v3Zm9 0v-3h3v3Zm43 0v-3h3v3Zm9 0v-3h3v3Z" fill="#aaa79f" />
          <path d="M22 108V96M138 108V96" stroke="#657481" stroke-width="1.2" />
          <circle cx="22" cy="94" r="2.2" fill="#a6cfdf" />
          <circle cx="138" cy="94" r="2.2" fill="#a6cfdf" />
        </g>
        <g v-if="level >= 4" fill="none" stroke="#e5e8e7" stroke-width="2.5">
          <path d="M66 120V96q14-12 28 0v24" />
          <g fill="#b8a4d8" stroke="none">
            <circle cx="70" cy="93" r="2" />
            <circle cx="80" cy="88" r="2" />
            <circle cx="90" cy="93" r="2" />
          </g>
        </g>
        <g v-if="level >= 5">
          <ellipse
            class="landmark-glint"
            cx="80"
            :cy="88 - grove"
            rx="20"
            ry="5"
            fill="none"
            stroke="#eacb80"
            stroke-width="2"
          />
          <g stroke="none">
            <circle cx="60" :cy="88 - grove" r="2.5" fill="#eacb80" />
            <circle cx="100" :cy="88 - grove" r="2.5" fill="#b8a4d8" />
            <circle cx="80" :cy="93 - grove" r="2.5" fill="#b8a4d8" />
            <path d="m28 118 4-12 4 12Zm96 0 4-12 4 12Z" :fill="option.colour" />
          </g>
        </g>
      </template>
      <template v-else-if="form === 'first-bell'">
        <!-- The porches stand behind the tower's foot; the belfry and its bell on top. -->
        <path
          d="M24 108 44 98h72l20 10-20 10H44Z"
          fill="#aaa79f"
          stroke="#657481"
          stroke-width="1"
        />
        <g v-if="level >= 4" stroke="#657481" stroke-width="1">
          <path
            d="M34 110V90M54 110V90M106 110V90M126 110V90"
            stroke="#e5e8e7"
            stroke-width="2.5"
          />
          <path d="m30 90 14-12 14 12Zm72 0 14-12 14 12Z" fill="#b8a4d8" />
          <path d="M36 108h16v-3H36Zm72 0h16v-3h-16Z" fill="#e5e8e7" />
        </g>
        <path d="M68 108v-6h24v6Z" fill="#aaa79f" stroke="#657481" stroke-width="1" />
        <template v-if="level >= 2">
          <path
            :d="`M71 102V${belfry}h18v${102 - belfry}Z`"
            fill="#aaa79f"
            stroke="#657481"
            stroke-width="1"
          />
          <path
            :d="`M70 ${belfry}h20M70 ${(102 + belfry) / 2}h20M70 101h20`"
            stroke="#e5e8e7"
            stroke-width="2.5"
          />
          <path d="M76 102v-8q4-5 8 0v8Z" fill="#657481" stroke="none" />
        </template>
        <g stroke="#e5e8e7" stroke-width="2.5">
          <path :d="level >= 2 ? `M71 ${belfry}v-18M89 ${belfry}v-18` : 'M64 102V62M96 102V62'" />
        </g>
        <path
          :d="level >= 2 ? `M67 ${belfry - 20}h26v3H67Z` : 'M60 59h40v4H60Z'"
          fill="#e5e8e7"
          stroke="#657481"
          stroke-width="0.8"
        />
        <path
          v-if="level >= 2"
          :d="`M66 ${belfry - 20} 80 ${belfry - 38} 94 ${belfry - 20}Z`"
          :fill="level >= 5 ? option.colour : '#b8a4d8'"
          stroke="#657481"
          stroke-width="1"
        />
        <g
          :class="{ 'landmark-swing': level >= 3 }"
          :style="{ transformOrigin: `80px ${level >= 2 ? belfry - 17 : 63}px` }"
        >
          <path :d="`M80 ${level >= 2 ? belfry - 17 : 63}v4`" stroke="#eacb80" stroke-width="1.5" />
          <path
            :d="`M73 ${level >= 2 ? belfry - 2 : 80}q0-13 7-13t7 13Z`"
            :fill="option.colour"
            stroke="#657481"
            stroke-width="1"
          />
          <path :d="`M72 ${level >= 2 ? belfry - 2 : 80}h16`" stroke="#eacb80" stroke-width="2" />
        </g>
        <g v-if="level >= 3">
          <circle
            cx="80"
            :cy="belfry + 14"
            r="6"
            fill="#e5e8e7"
            stroke="#eacb80"
            stroke-width="1.5"
          />
          <circle cx="80" :cy="belfry + 10.5" r="1.5" fill="#eacb80" stroke="none" />
          <circle cx="83.5" :cy="belfry + 14" r="1.5" fill="#a6cfdf" stroke="none" />
          <circle cx="80" :cy="belfry + 17.5" r="1.5" fill="#a6cfdf" stroke="none" />
          <circle cx="76.5" :cy="belfry + 14" r="1.5" fill="#a6cfdf" stroke="none" />
          <g stroke="none">
            <path d="M22 108V96M138 108V96" stroke="#657481" stroke-width="1.2" />
            <circle cx="22" cy="94" r="2.2" fill="#a6cfdf" />
            <circle cx="138" cy="94" r="2.2" fill="#a6cfdf" />
          </g>
        </g>
        <g v-if="level >= 5" stroke="none">
          <path
            class="landmark-glint"
            :d="`m80 ${belfry - 52} 4 14h-8Z`"
            :fill="option.colour"
            stroke="#657481"
            stroke-width="0.8"
          />
          <circle cx="80" :cy="belfry - 53" r="2" fill="#eacb80" />
          <path d="m58 120 4-11 4 11Zm36 0 4-11 4 11Z" fill="#a6cfdf" />
        </g>
      </template>
      <template v-else-if="form === 'moonstone-carousel'">
        <!-- The fence and benches behind, the deck, its seats, then the canopy above. -->
        <path
          d="M24 108 44 98h72l20 10-20 10H44Z"
          fill="#aaa79f"
          stroke="#657481"
          stroke-width="1"
        />
        <g v-if="level >= 4" fill="none" stroke="#e5e8e7" stroke-width="1.5">
          <path d="M66 117q-42-1-44-11 2-10 58-12 56 2 58 12-2 10-44 11" />
          <path
            d="M28 110v-7M36 101v-6M52 97v-6M108 97v-6M124 101v-6M132 110v-7"
            stroke="#657481"
          />
          <path d="M26 98h14v-3H26Zm94 0h14v-3h-14Z" fill="#e5e8e7" stroke="none" />
        </g>
        <ellipse cx="80" cy="102" rx="40" ry="8" fill="#e5e8e7" stroke="#eacb80" stroke-width="2" />
        <path :d="`M80 100V${carousel}`" stroke="#eacb80" stroke-width="3" />
        <g stroke="#657481" stroke-width="1">
          <path :d="`M52 ${carousel + 2}v34M108 ${carousel + 2}v34M80 ${carousel + 2}v42`" />
          <path v-if="level >= 4" :d="`M64 ${carousel + 2}v30M96 ${carousel + 2}v30`" />
        </g>
        <g :class="{ 'landmark-glint': level >= 3 }">
          <g
            v-for="[x, y] in [
              [52, 92],
              [108, 92],
              [80, 100],
            ]"
            :key="x"
          >
            <path
              :d="`M${x - 7} ${y}h14v-6H${x - 7}Z`"
              fill="#e5e8e7"
              stroke="#657481"
              stroke-width="0.8"
            />
            <path :d="`M${x - 4} ${y - 6}h8v-4h-8Z`" :fill="option.colour" stroke="none" />
            <circle :cx="x - 5" :cy="y + 1" r="2" fill="#657481" stroke="none" />
            <circle :cx="x + 5" :cy="y + 1" r="2" fill="#657481" stroke="none" />
          </g>
          <g v-if="level >= 4" stroke="none">
            <circle cx="64" cy="86" r="4" fill="#b8a4d8" />
            <circle cx="96" cy="86" r="4" fill="#b8a4d8" />
            <path
              d="M60 86H50M60 84l-9-3M100 86h10m-10-2 9-3"
              stroke="#eacb80"
              stroke-width="1.2"
            />
          </g>
        </g>
        <template v-if="level >= 2">
          <path
            :d="`M42 ${carousel}h76v6H42Z`"
            fill="#e5e8e7"
            stroke="#657481"
            stroke-width="0.8"
          />
          <path
            :d="`M42 ${carousel + 6}q4.75 4 9.5 0t9.5 0 9.5 0 9.5 0 9.5 0 9.5 0 9.5 0 9.5 0`"
            fill="none"
            stroke="#eacb80"
            stroke-width="2"
          />
          <path
            :d="`M38 ${carousel} 80 ${carousel - 26} 122 ${carousel}Z`"
            :fill="option.colour"
            stroke="#657481"
            stroke-width="1"
          />
          <circle cx="80" :cy="carousel - 27" r="2.5" fill="#eacb80" stroke="none" />
        </template>
        <g v-if="level >= 5" stroke="none">
          <path :d="`m70 ${carousel - 22} 3-6 3 6-3 4Zm14 0 3-6 3 6-3 4Z`" fill="#b8a4d8" />
          <path
            class="landmark-glint"
            :d="`m80 ${carousel - 48} 5 18-5 4-5-4Z`"
            fill="#a6cfdf"
            stroke="#657481"
            stroke-width="0.8"
          />
          <path d="M22 108V90M138 108V90" stroke="#657481" stroke-width="1.2" />
          <circle cx="22" cy="88" r="2.4" fill="#eacb80" />
          <circle cx="138" cy="88" r="2.4" fill="#eacb80" />
        </g>
      </template>
      <MoonShapes v-else-if="starward" :shapes="starward" />
      <template v-else-if="form === 'steady-lens'">
        <!-- Memory stacks behind, then the panel under its flat canopy, then the wings. -->
        <g v-if="level >= 4" fill="#ece9e1" stroke="#657481" stroke-width="1">
          <path d="M34 108V70h12v38ZM48 108V62h12v46ZM100 108V62h12v46ZM114 108V70h12v38Z" />
          <path
            d="M37 78h6m-6 8h6m-6 8h6M51 70h6m-6 8h6m-6 8h6m-6 8h6M103 70h6m-6 8h6m-6 8h6m-6 8h6M117 78h6m-6 8h6m-6 8h6"
            stroke="#27365a"
            stroke-width="2.5"
          />
        </g>
        <g v-if="level >= 5">
          <path d="M80 44V14" stroke="#657481" stroke-width="1.5" />
          <circle cx="80" cy="13" r="2.5" fill="#e8b84a" stroke="none" />
          <path d="M66 54V44h28v10Z" fill="#a9dbe0" stroke="#27365a" stroke-width="1.5" />
          <path d="M63 44h34" stroke="#e8b84a" stroke-width="2.5" />
        </g>
        <path d="M52 108V58M108 108V58" stroke="#ece9e1" stroke-width="3" />
        <path d="M44 58h72v-6H44Z" fill="#27365a" stroke="none" />
        <path d="M42 59h76" stroke="#e8b84a" stroke-width="2" />
        <path d="M64 108V64h32v44Z" fill="#ece9e1" stroke="#657481" stroke-width="1" />
        <path d="M68 104V68h24v36Z" fill="#161b28" stroke="none" />
        <circle cx="80" cy="79" r="6.5" fill="#161b28" stroke="#e8b84a" stroke-width="2" />
        <circle class="landmark-lens" cx="80" cy="79" r="4" fill="#e23a2c" stroke="none" />
        <circle cx="81.5" cy="77.5" r="1.2" fill="#ffb199" stroke="none" />
        <path d="M73 93h14M73 96h14M73 99h14" stroke="#657481" stroke-width="1" />
        <g v-if="level >= 2" stroke="#657481" stroke-width="1">
          <path d="M30 108V88l26-3v23ZM130 108V88l-26-3v23Z" fill="#ece9e1" />
          <path d="M31 88l25-3M129 88l-25-3" stroke="#161b28" stroke-width="3" />
          <path
            d="M36 86h2m4-.5h2m4-.5h2M122 86h2m-8-.5h2m-8-.5h2"
            stroke="#e8b84a"
            stroke-width="2"
          />
        </g>
        <g v-if="level >= 3" stroke="none">
          <path d="M66 116h28v3H66Z" fill="#ece9e1" />
          <circle
            v-for="x in [26, 44, 116, 134]"
            :key="x"
            :cx="x"
            cy="111"
            r="2.2"
            fill="#e8b84a"
          />
        </g>
        <g v-if="level >= 5" stroke="none">
          <path d="M20 116h10v-6H20ZM130 116h10v-6h-10Z" fill="#27365a" />
          <path d="m25 100 4 5-4 5-4-5ZM135 100l4 5-4 5-4-5Z" fill="#9b91c4" />
        </g>
      </template>
      <template v-else-if="form === 'twin-wheel'">
        <g v-if="level >= 5" stroke="none">
          <path d="M44 108 80 100 116 108 80 118Z" fill="#ece9e1" />
          <path d="M44 108 80 118 116 108" fill="none" stroke="#e8b84a" stroke-width="2" />
          <circle v-for="x in [40, 120]" :key="x" :cx="x" cy="100" r="2.2" fill="#e8b84a" />
        </g>
        <path
          d="M70 108 76 62h8l6 46Z"
          fill="#ece9e1"
          stroke="#657481"
          stroke-width="1"
          :transform="level >= 5 ? 'translate(0 -6)' : undefined"
        />
        <g :transform="level >= 5 ? 'translate(0 -8)' : undefined">
          <path d="M74 60h12v5H74Z" fill="#e8b84a" stroke="none" />
          <!-- The far wheel: an open gold frame at first, clad from level 3. -->
          <g v-if="level >= 2" fill="none">
            <ellipse
              cx="66"
              cy="46"
              rx="15"
              ry="30"
              :stroke="level >= 3 ? '#ece9e1' : '#e8b84a'"
              :stroke-width="level >= 3 ? 6 : 2.5"
            />
            <ellipse
              v-if="level >= 3"
              cx="66"
              cy="46"
              rx="18.5"
              ry="33.5"
              stroke="#27365a"
              stroke-width="1.2"
            />
            <path
              d="M66 16v60M52 34l28 24M52 58l28-24"
              :stroke="level >= 3 ? '#ece9e1' : '#e8b84a'"
              stroke-width="1.5"
            />
          </g>
          <path
            :d="level >= 4 ? 'M42 46h76' : 'M60 46h42'"
            stroke="#ece9e1"
            stroke-width="5"
            fill="none"
          />
          <g fill="none">
            <ellipse cx="94" cy="46" rx="15" ry="30" stroke="#ece9e1" stroke-width="6" />
            <ellipse cx="94" cy="46" rx="18.5" ry="33.5" stroke="#27365a" stroke-width="1.2" />
            <path d="M94 16v60M80 34l28 24M80 58l28-24" stroke="#ece9e1" stroke-width="2" />
          </g>
          <path d="M88 40h12v12H88Z" fill="#27365a" stroke="none" />
          <g v-if="level >= 3" stroke="none">
            <path d="M100 42h6v8h-6Z" fill="#27365a" />
            <circle class="landmark-glint" cx="107" cy="46" r="2" fill="#f3cf6b" />
          </g>
          <g v-if="level >= 4" stroke="none">
            <path d="M116 42h4v8h-4ZM40 42h4v8h-4Z" fill="#e8b84a" />
            <path d="M28 28h10v14H28ZM28 50h10v14H28Z" fill="#27365a" />
            <path d="M33 42v8" stroke="#657481" stroke-width="1.2" />
            <path d="M128 40h14l4 3-4 3h-14Z" fill="#ece9e1" stroke="#657481" stroke-width="0.8" />
            <path d="M124 49l-6 5h10Z" fill="#ece9e1" />
            <path d="M120 46h8" stroke="#e8b84a" stroke-width="1" />
          </g>
        </g>
      </template>
      <template v-else-if="form === 'work-pod'">
        <!-- The bay hoop behind, the cradle, the pod, then its arms over the sample. -->
        <g v-if="level >= 4" fill="none">
          <circle cx="80" cy="56" r="36" stroke="#ece9e1" stroke-width="5" />
          <circle cx="80" cy="56" r="31" stroke="#e8b84a" stroke-width="1.5" />
        </g>
        <g v-if="level >= 5" stroke="none">
          <path d="M34 108V40" stroke="#657481" stroke-width="1.5" />
          <path d="M26 36q8 8 16 0Z" fill="#ece9e1" stroke="#657481" stroke-width="1" />
          <circle cx="34" cy="33" r="1.6" fill="#e8b84a" />
        </g>
        <path
          d="M56 108q-2-34 8-46M104 108q2-34-8-46"
          fill="none"
          stroke="#27365a"
          stroke-width="4"
        />
        <path d="M52 108h56v-5H52Z" fill="#ece9e1" stroke="none" />
        <g v-if="level >= 4" stroke="none">
          <path
            d="M50 52h8v16h-8ZM102 52h8v16h-8Z"
            fill="#ece9e1"
            stroke="#657481"
            stroke-width="0.8"
          />
        </g>
        <circle cx="80" cy="56" r="24" fill="#f3ecd9" stroke="#657481" stroke-width="1" />
        <path d="M57 63q23 8 46 0" fill="none" stroke="#e8b84a" stroke-width="2.5" />
        <circle cx="80" cy="50" r="11" fill="#161b28" stroke="#e8b84a" stroke-width="2.5" />
        <g v-if="level >= 3" stroke="none">
          <circle v-for="x in [72, 80, 88]" :key="x" :cx="x" cy="35" r="1.8" fill="#f3cf6b" />
          <path d="M80 32V22" stroke="#657481" stroke-width="1" />
          <circle cx="80" cy="21" r="1.5" fill="#e8b84a" />
        </g>
        <path d="M72 112h16v-9H72Z" fill="#ece9e1" stroke="#657481" stroke-width="0.8" />
        <path d="M70 103h20" stroke="#e8b84a" stroke-width="2" />
        <path
          class="landmark-glint"
          d="m80 86 5 8-5 8-5-8Z"
          :fill="option.colour"
          stroke="#ece9e1"
          stroke-width="0.8"
        />
        <g v-if="level >= 2" fill="none" stroke="#f3ecd9" stroke-width="4.5">
          <path d="M64 70 42 62 72 88M96 70l22-8-30 26" />
          <path d="m72 88-3 6m3-6 5 4M88 88l3 6m-3-6-5 4" stroke="#e8b84a" stroke-width="2" />
          <g fill="#27365a" stroke="none">
            <circle cx="64" cy="70" r="4" />
            <circle cx="42" cy="62" r="4" />
            <circle cx="72" cy="88" r="3.2" />
            <circle cx="96" cy="70" r="4" />
            <circle cx="118" cy="62" r="4" />
            <circle cx="88" cy="88" r="3.2" />
          </g>
          <g fill="#fff3d2" stroke="none">
            <circle cx="76" cy="86" r="2" />
            <circle cx="84" cy="86" r="2" />
          </g>
        </g>
        <g v-if="level >= 4" stroke="none">
          <path d="M38 112h12v-6H38ZM110 112h12v-6h-12Z" fill="#ece9e1" />
          <path
            d="M39 106h10v-9H39ZM111 106h10v-9h-10Z"
            fill="#a9dbe0"
            fill-opacity="0.6"
            stroke="#657481"
            stroke-width="0.8"
          />
          <path d="m44 99 2 3-2 3-2-3Z" fill="#e8b84a" />
          <path d="m116 99 2 3-2 3-2-3Z" fill="#76b0a6" />
        </g>
        <g v-if="level >= 5" fill="none" stroke="#e8b84a" stroke-width="1.5">
          <path d="M22 104h38M100 104h38" />
          <g fill="#e8b84a" stroke="none">
            <circle v-for="x in [22, 138]" :key="x" :cx="x" cy="101" r="2.2" />
          </g>
        </g>
      </template>
      <template v-else-if="form === 'headframe'">
        <path d="M20 110V82h30v28Z" :fill="walls" />
        <path d="m15 84 20-15 20 15Z" fill="#655343" />
        <path d="M50 110 73 26h14l23 84" fill="none" :stroke="option.colour" stroke-width="7" />
        <path d="M64 110 77 46m19 64L83 46" fill="none" :stroke="option.colour" stroke-width="4" />
        <circle cx="80" cy="24" r="15" fill="none" stroke="#655343" stroke-width="4" />
        <path d="M80 9v30M65 24h30" stroke="#cc954f" stroke-width="2" />
        <path d="M108 108V93h34v15Z" fill="#655343" />
        <circle cx="117" cy="89" r="5" fill="#9b91c4" />
        <circle cx="126" cy="87" r="6" fill="#76b0a6" />
        <circle cx="135" cy="90" r="5" fill="#cc954f" />
      </template>
      <template v-else-if="form === 'windpump'">
        <path d="M64 111 76 40h8l12 71M68 88h24M72 64h16" fill="none" stroke-width="4" />
        <path
          d="M80 34V12m0 22 16-16m-16 16h22m-22 0 16 16m-16-16v22m0-22L64 50m16-16H58m22 0L64 18"
          :stroke="option.colour"
          stroke-width="7"
        />
        <circle cx="80" cy="34" r="23" fill="none" stroke-width="3" />
        <path d="M86 30h36l-6 8H86Z" />
        <path d="M108 111V80h28v31Z" fill="#9c6a3c" />
        <path d="M18 111v-8h36v8Z" fill="#8a5a34" />
        <path d="M22 103a5 5 0 0 1 10 0m2 0a5 5 0 0 1 10 0m2 0a5 5 0 0 1 8 0" fill="#8caf80" />
      </template>
      <template v-else-if="form === 'hall'">
        <path d="M19 108V56h47v49M94 105V56h47v52" :fill="walls" />
        <path d="m13 58 29-29 30 29ZM88 58l30-29 30 29Z" />
        <path d="M14 85h132v10H14Z" />
        <path d="M23 96v16M49 96v16M80 96v16M112 96v16M138 96v16" stroke-width="5" />
        <path
          d="M27 62h11v16H27ZM47 62h11v16H47ZM102 62h11v16h-11ZM122 62h11v16h-11Z"
          fill="#a0ccc4"
        />
      </template>
      <template v-else-if="form === 'station'">
        <path
          d="M80 54V22M80 54 57 31m23 23 23-23M80 54H48m32 0h32"
          stroke="#cc954f"
          stroke-width="3"
        />
        <path d="M58 54a22 22 0 0 1 44 0Z" fill="#cc954f" />
        <path d="M14 54h132v12H14Z" />
        <path d="M28 66v45m104-45v45" stroke="#ddd1b5" stroke-width="5" />
        <path d="M52 111V86h12v25ZM96 111V86h12v25Z" />
        <path d="M74 111V86h12v25Z" fill="#41658f" />
        <circle cx="58" cy="81" r="5" fill="#f5ddb0" />
        <circle cx="80" cy="81" r="5" fill="#f5ddb0" />
        <circle cx="102" cy="81" r="5" fill="#f5ddb0" />
      </template>
      <template v-else-if="form === 'diner'">
        <path d="M134 111V36" stroke-width="5" />
        <circle cx="134" cy="30" r="12" fill="#bd705f" />
        <rect x="14" y="66" width="108" height="42" rx="21" />
        <path d="M26 82h84" stroke="#a0ccc4" stroke-width="11" />
        <path d="M17 96h102" stroke="#d9dee2" stroke-width="4" />
        <path d="M8 62h120v6H8Z" fill="#ddd1b5" />
        <path d="M48 48h40v14H48Z" fill="#bd705f" />
      </template>
      <template v-else-if="form === 'screen'">
        <path d="M38 111V70m84 41V70" stroke-width="6" />
        <rect x="24" y="16" width="112" height="58" rx="3" fill="#393c43" />
        <path d="M30 22h17v46H30Z" fill="#f5ddb0" />
        <path d="M47 22h17v46H47Z" fill="#e8bf79" />
        <path d="M64 22h16v46H64Z" fill="#52948e" />
        <path d="M80 22h16v46H80Z" fill="#8caf80" />
        <path d="M96 22h17v46H96Z" fill="#bd705f" />
        <path d="M113 22h17v46h-17Z" />
        <path d="M40 111v-9h80v9Z" :fill="walls" />
        <path d="M6 111V80h22v31Zm126 0V80h22v31Z" fill="#393c43" />
      </template>
      <template v-else-if="form === 'dome'">
        <path d="M35 109V61h90v48Z" :fill="walls" />
        <path d="M27 62a53 42 0 0 1 106 0Z" />
        <path
          d="M39 64v45M56 64v49M80 64v51M104 64v49M121 64v45"
          stroke="#91785e"
          stroke-width="5"
        />
        <path d="m89 33 21-18" :stroke="trim" stroke-width="8" />
      </template>
      <template v-else-if="form === 'solar'">
        <ellipse cx="80" cy="108" rx="54" ry="7" fill="none" stroke="#8caf80" stroke-width="6" />
        <path d="M76 111V40h8v71Z" :fill="walls" />
        <path d="m64 111 16-18 16 18Z" :fill="walls" />
        <g fill="#41658f">
          <path d="m80 40-54-8 6 13ZM80 40l54-8-6 13ZM80 40 50 8l-2 14ZM80 40l30-32 2 14Z" />
        </g>
        <g fill="#52948e">
          <path d="m80 40-46-26 2 14ZM80 40l46-26-2 14ZM80 40 72 2l-8 12ZM80 40l8-38 8 12Z" />
        </g>
        <circle cx="80" cy="40" r="7" />
      </template>
      <template v-else-if="form === 'loop'">
        <path d="M10 108h140" :stroke="option.colour" stroke-width="7" />
        <circle cx="80" cy="60" r="44" fill="none" :stroke="option.colour" stroke-width="10" />
        <circle cx="80" cy="60" r="36" fill="none" stroke="#f5ddb0" stroke-width="3" />
        <ellipse cx="114" cy="26" rx="18" ry="9" transform="rotate(45 114 26)" fill="#ddd1b5" />
        <ellipse cx="114" cy="26" rx="11" ry="5" transform="rotate(45 114 26)" fill="#a0ccc4" />
      </template>
      <template v-else-if="form === 'glass'">
        <path d="M18 109V69h34v40M108 109V69h34v40M50 111V52h60v59" fill="#a0ccc4" />
        <path d="M13 69a22 23 0 0 1 44 0ZM103 69a22 23 0 0 1 44 0ZM46 52a34 35 0 0 1 68 0Z" />
        <path
          d="M24 72v36M46 72v36M61 57v55M80 54v61M99 57v55M117 72v36M136 72v36"
          stroke-width="3"
        />
      </template>
      <template v-else-if="form === 'theatre'">
        <path d="m30 75-7-44 17-9 19 25 9-33h24l9 33 19-25 17 9-7 44Z" />
        <path
          d="M25 92q55 24 110 0v14q-55 24-110 0ZM35 82q45 19 90 0v10q-45 23-90 0Z"
          :fill="walls"
        />
        <path d="M48 74h64v10H48Z" fill="#91785e" />
      </template>
      <template v-else-if="form === 'springs'">
        <path d="M14 110V96h132v14Z" :fill="walls" />
        <ellipse cx="80" cy="96" rx="66" ry="9" />
        <path d="M34 92V80h92v12Z" :fill="walls" />
        <ellipse cx="80" cy="80" rx="46" ry="7" />
        <path d="M52 77V66h56v11Z" :fill="walls" />
        <ellipse cx="80" cy="66" rx="28" ry="5" />
        <path
          d="M70 58q-6-8 0-16t0-16M90 58q-6-8 0-16t0-16"
          fill="none"
          stroke="#f4f1ea"
          stroke-width="4"
        />
        <path d="M8 104V72m144 32V72" stroke-width="2" />
        <circle cx="8" cy="69" r="5" fill="#e8bf79" />
        <circle cx="152" cy="69" r="5" fill="#e8bf79" />
      </template>
      <template v-else-if="form === 'lotus'">
        <path d="M26 112v-7h108v7Z" :fill="walls" />
        <path d="M44 105V64m18 41V62m36 43V62m18 43V64" stroke="#f4ead5" stroke-width="5" />
        <path d="M80 62C60 50 30 52 16 64c24 4 46 2 64-2Zm0 0c20-12 50-10 64 2-24 4-46 2-64-2Z" />
        <path
          d="M80 62C66 46 56 30 58 16c13 10 22 26 22 46Zm0 0c14-16 24-32 22-46-13 10-22 26-22 46Z"
          fill="#f4ead5"
        />
        <ellipse cx="80" cy="46" rx="8" ry="15" fill="#f5ddb0" />
        <circle cx="53" cy="74" r="4" fill="#e8bf79" />
        <circle cx="107" cy="74" r="4" fill="#e8bf79" />
      </template>
      <template v-else-if="form === 'spire'">
        <path d="m48 113 26-95h12l26 95M59 80h42M67 51h26" fill="none" stroke-width="5" />
        <ellipse cx="80" cy="27" rx="25" ry="8" />
        <ellipse cx="80" cy="64" rx="27" ry="8" fill="none" stroke-width="4" />
      </template>
      <template v-else-if="form === 'orbits'">
        <ellipse cx="80" cy="102" rx="56" ry="10" fill="#8caf80" />
        <path d="M80 102V40" stroke-width="4" />
        <circle cx="80" cy="34" r="12" fill="#cc954f" />
        <ellipse cx="80" cy="46" rx="44" ry="10" fill="none" stroke-width="2" />
        <circle cx="122" cy="48" r="6" fill="#9c86d0" />
        <circle cx="44" cy="44" r="5" fill="#5fb8a8" />
      </template>
      <template v-else-if="form === 'comet'">
        <path d="M40 110V64a40 40 0 0 1 80 0v46h-12V64a28 28 0 0 0-56 0v46Z" />
        <circle cx="116" cy="20" r="9" fill="#fff3c8" />
        <circle
          v-for="n in 5"
          :key="n"
          :cx="116 - n * 11"
          :cy="20 + n * 4"
          :r="7 - n"
          fill="#cc954f"
        />
      </template>
      <template v-else-if="form === 'aurora'">
        <path d="M34 110V92h92v18Z" :fill="walls" />
        <path d="M38 92a42 40 0 0 1 84 0Z" fill="#a0ccc4" />
        <path
          d="M44 40q16-30 30 0M70 30q16-30 30 0M96 40q16-30 30 0"
          fill="none"
          stroke-width="7"
        />
      </template>
      <template v-else-if="form === 'lantern-walk'">
        <g v-for="x in [42, 66, 94, 118]" :key="x">
          <path :d="`M${x} 110V54`" stroke-width="3" />
          <circle :cx="x - 5" cy="52" r="5" />
          <circle :cx="x + 5" cy="52" r="5" fill="#f0c45a" />
        </g>
        <path d="M40 44q40-34 80 0" fill="none" stroke-width="5" />
      </template>
      <template v-else-if="form === 'globes'">
        <ellipse cx="80" cy="100" rx="50" ry="12" :fill="walls" />
        <ellipse cx="80" cy="96" rx="44" ry="9" fill="#7fc0d0" />
        <path d="M62 96V56M104 96V66" stroke-width="4" />
        <circle cx="62" cy="40" r="16" />
        <path d="M54 34q8-6 14 2" fill="none" stroke="#8caf80" stroke-width="5" />
        <circle cx="104" cy="56" r="11" fill="#f1eee6" />
      </template>
      <template v-else-if="form === 'welcome-arch'">
        <path d="M34 110V28h14v82ZM112 110V28h14v82Z" :fill="walls" />
        <path d="M28 20h104v14H28Z" />
        <path d="M50 54h4v26h-4ZM106 54h4v26h-4Z" />
        <circle cx="72" cy="12" r="7" fill="#4f8fc7" />
        <circle cx="88" cy="12" r="5" fill="#f1eee6" />
        <path d="M60 106h40v-8H60Z" fill="#b88757" />
      </template>
      <template v-else>
        <path d="M54 112V77h52v35ZM59 77V48h42v29ZM64 48V22h32v26Z" :fill="walls" />
        <circle cx="80" cy="36" r="12" fill="#fff8e8" />
        <path d="M80 27v10l7 4" fill="none" />
        <path d="m57 22 23-15 23 15Z" />
      </template>
    </g>
    <g
      v-if="lunar && !mineral && !signal && !hollowborn && !starward && level >= 2"
      stroke="#e5e8e7"
      stroke-width="2"
    >
      <path d="M12 108V94h24v10Zm112-4V94h24v14Z" :fill="option.colour" />
      <path v-if="level >= 3" d="M20 91V78m120 13V78" stroke="#eacb80" stroke-width="4" />
      <path v-if="level >= 4" d="M18 94V48m124 46V48" />
      <path
        v-if="level >= 5"
        d="M18 48h124M65 48l4-15 5 15m2 0 4-22 5 22m2 0 4-15 5 15"
        :fill="option.colour"
      />
    </g>
    <g v-if="active && !lunar" class="landmark-fountain">
      <g :transform="timeless ? undefined : 'translate(80 118) scale(.7) translate(-80 -118)'">
        <path d="M59 114q21-8 42 0v5q-21 13-42 0Z" fill="#d9ceb4" stroke="#a08c6b" />
        <ellipse cx="80" cy="114" rx="20" ry="6" fill="#eee4cd" stroke="#b6a58b" />
        <ellipse cx="80" cy="114" rx="16" ry="4" fill="#5aabae" />
        <path d="M76 113q4-9 1-15h6q-3 6 1 15Z" fill="#d9ceb4" />
        <path d="M70 96q10 3 20 0l-3 5q-7 4-14 0Z" fill="#eee4cd" stroke="#b6a58b" />
        <ellipse cx="80" cy="96" rx="10" ry="3" fill="#5aabae" />
        <path
          d="M73 96q-5-13-8 16m22-16q5-13 8 16M80 95q-6-17-9 15m9-15q6-17 9 15"
          fill="none"
          stroke="#9bd9d7"
          stroke-width="1.4"
          stroke-linecap="round"
        />
        <g class="landmark-water" fill="#e0f5ed">
          <circle cx="66" cy="102" r="1" />
          <circle cx="92" cy="99" r="1" />
          <ellipse cx="66" cy="114" rx="3" ry="1" fill="none" stroke="#c3eae1" />
          <ellipse cx="94" cy="114" rx="3" ry="1" fill="none" stroke="#c3eae1" />
        </g>
      </g>
    </g>
    <path
      v-if="!timeless && !lunar && !mineral && level >= 5"
      d="M38 117V92q42-24 84 0v25M38 94V84M122 94V84"
      fill="none"
      stroke="#cc954f"
      stroke-width="3"
    />
    <g v-if="scaffold" class="landmark-scaffold" fill="none" stroke-linecap="round">
      <path d="M26 116V22M54 116V22M106 116V22M134 116V22" stroke="#9a754c" stroke-width="2.5" />
      <path d="M22 96h116M22 74h116M22 52h116M22 30h116" stroke="#c2a16b" stroke-width="3.5" />
      <path d="M26 96 54 74M106 74l28-22M54 52 26 30M134 30l-28 22" stroke="#a8835a" />
    </g>
  </svg>
</template>
<script setup>
import { computed, useId } from 'vue';
import { MOONSTONE_LANDMARK_FORMS } from '../../game/town/TownMoonstoneLandmarks';
import { SIGNAL_LANDMARK_FORMS } from '../../game/town/moon/MoonSignalLandmarks';
import { HOLLOWBORN_LANDMARK_FORMS } from '../../game/town/moon/MoonHollowbornLandmarks';
import { LANDMARK_BY_ID, PERSONAL_AREAS, LANDMARK_PROGRESSION } from '../../data/townLandmarks';
import { settlementOf } from '../../data/settlements';
import TownCrest from './TownCrest.vue';
import MoonShapes from './TownMoonShapes.vue';
import { starwardLandmarkDrawing } from './starwardLandmarkDrawings';
const props = defineProps({
  choice: { type: String, required: true },
  stage: { type: Number, default: 1 },
  paint: { type: Object, default: () => ({}) },
  crest: { type: Object, default: null },
  // A level still under construction stands inside scaffolding.
  scaffold: Boolean,
  map: Boolean,
});
const option = computed(() => ({
  ...LANDMARK_BY_ID[props.choice],
  colour: props.paint?.roof || LANDMARK_BY_ID[props.choice].colour,
}));
const form = computed(() => option.value.form);
const mineral = computed(() => MOONSTONE_LANDMARK_FORMS.includes(form.value));
// Voyagers' Court draws every level of its own designs: none of the shared lunar extras.
const signal = computed(() => SIGNAL_LANDMARK_FORMS.includes(form.value));
// Hollowborn Square's designs draw every level of their own too.
const hollowborn = computed(() => HOLLOWBORN_LANDMARK_FORMS.includes(form.value));
// Mariners' Reach's and the Garden of Departures' designs, as plain shapes per level.
const starward = computed(() => starwardLandmarkDrawing(form.value, level.value));
// Where each Hollowborn design's tallest part reaches at this level: the grove's elder tree,
// the bell tower's belfry floor and the carousel's canopy rim.
const grove = computed(() => (level.value >= 5 ? 66 : 48 + level.value * 3));
const belfry = computed(() => (level.value >= 3 ? 56 : 64));
const carousel = computed(() => (level.value >= 2 ? 56 : 68));
// The site's settlement (settlements.js): its own sky and stone.
const settlement = computed(() =>
  settlementOf(PERSONAL_AREAS.find((area) => area.choices.includes(props.choice))),
);
const lunar = computed(() => settlement.value.art === 'moon');
// The town's paint, or the settlement's stone and the trim and brass every unpainted
// monument shares.
const walls = computed(() => props.paint?.walls || settlement.value.monumentStone);
const trim = computed(() => props.paint?.trim || '#655343');
const timeless = computed(
  () => PERSONAL_AREAS.find((area) => area.choices.includes(props.choice))?.timeless,
);
const level = computed(() =>
  Math.max(1, Math.min(LANDMARK_PROGRESSION.levels.length, props.stage)),
);
const active = computed(() => timeless.value || level.value >= LANDMARK_PROGRESSION.animationLevel);
const gradient = useId();
</script>

<style scoped>
.landmark-active .landmark-orbits {
  transform-origin: 80px 54px;
  animation: monument-orbit 18s linear infinite;
}
.landmark-active .landmark-glint {
  animation: monument-glint 3s ease-in-out infinite alternate;
}
.landmark-active .landmark-swing {
  animation: monument-swing 2s ease-in-out infinite alternate;
}
.landmark-water {
  animation: monument-water 1.5s ease-in-out infinite alternate;
}
@keyframes monument-orbit {
  to {
    transform: rotate(360deg);
  }
}
@keyframes monument-swing {
  from {
    transform: rotate(-9deg);
  }
  to {
    transform: rotate(9deg);
  }
}
@keyframes monument-glint {
  to {
    opacity: 0.45;
  }
}
@keyframes monument-water {
  to {
    opacity: 0.45;
  }
}
@media (prefers-reduced-motion: reduce) {
  .personal-design-art * {
    animation: none !important;
  }
}
</style>
