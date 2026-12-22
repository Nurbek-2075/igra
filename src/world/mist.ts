import * as THREE from 'three';

/**
 * Дымка в низинах поверх обычного тумана three. Подключается один раз при загрузке world.ts,
 * до сборки шейдеров. Работает только вдали (от 110 м) и низко над землёй: подножия гор
 * тонут в дымке, вершины чистые, войска рядом с камерой не затрагиваются.
 */
THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif`;

THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  // Мировая точка из видовой: поворот камеры обратим транспонированием.
  vFogWorld = cameraPosition + transpose(mat3(viewMatrix)) * mvPosition.xyz;
#endif`;

THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;

THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  float mistLow = exp( - max( vFogWorld.y - 6.0, 0.0 ) * 0.04 );
  float mistFar = smoothstep( 110.0, 460.0, vFogDepth );
  fogFactor = max( fogFactor, mistLow * mistFar * 0.55 );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`;
