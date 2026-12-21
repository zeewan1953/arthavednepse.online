"use client";
import { memo, useEffect, useRef, useState } from "react";
import type { PlanetKey } from "./planets";

// Textures are static files in /public/cosmic/textures. At runtime they are
// loaded from the web server / CDN (never from a local disk path).
// NEXT_PUBLIC_BASE_PATH lets hosting under a sub-path work unchanged.
const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");
// 512×256 WebP textures: enough for the on-screen globe size, 1/4 of the GPU
// memory of the old 768×384 set and much faster to upload.
const TEX = `${BASE_PATH}/cosmic/textures/lite/`;

type TexSet = {
  base: string;
  clouds?: string;
  night?: string;
  ring?: boolean;
  fallback: string;
  radius: number;
  cameraZ: number;
  tiltZ: number;
  spin: number;
  cloudSpin?: number;
  light: string;
  atmo: string;
  atmoStrength: number;
  initialRot: number;
};

const SPEC: Record<PlanetKey, TexSet> = {
  mercury: {
    base: TEX + "2k_mercury.webp",
    fallback: "#9a948c",
    radius: 0.88,
    cameraZ: 4.6,
    tiltZ: 0.02,
    spin: 0.045,
    light: "#f6f1ea",
    atmo: "#c9c2b6",
    atmoStrength: 0.22,
    initialRot: 0.3,
  },
  venus: {
    base: TEX + "2k_venus_atmosphere.webp",
    fallback: "#d9b77a",
    radius: 0.98,
    cameraZ: 4.4,
    tiltZ: 0.05,
    spin: 0.03,
    light: "#fff2dc",
    atmo: "#ffd9a0",
    atmoStrength: 0.6,
    initialRot: 0.5,
  },
  earth: {
    base: TEX + "2k_earth_daymap.webp",
    clouds: TEX + "2k_earth_clouds.webp",
    night: TEX + "2k_earth_nightmap.webp",
    fallback: "#1b4f9c",
    radius: 1,
    cameraZ: 4.35,
    tiltZ: 0.41,
    spin: 0.075,
    cloudSpin: 0.095,
    light: "#fff6e8",
    atmo: "#5fb6ff",
    atmoStrength: 0.85,
    initialRot: 0.2,
  },
  mars: {
    base: TEX + "2k_mars.webp",
    fallback: "#b4532f",
    radius: 0.92,
    cameraZ: 4.5,
    tiltZ: 0.24,
    spin: 0.07,
    light: "#ffe9d6",
    atmo: "#ff9a73",
    atmoStrength: 0.4,
    initialRot: 0.2,
  },
  jupiter: {
    base: TEX + "2k_jupiter.webp",
    fallback: "#c58b57",
    radius: 1.08,
    cameraZ: 4.15,
    tiltZ: 0.06,
    spin: 0.1,
    light: "#fff1dd",
    atmo: "#ffd6a3",
    atmoStrength: 0.45,
    // Shows the atmospheric bands and the Great Red Spot on first paint.
    initialRot: -0.35,
  },
  saturn: {
    base: TEX + "2k_saturn.webp",
    ring: true,
    fallback: "#d8c08a",
    radius: 0.7,
    cameraZ: 5.7,
    tiltZ: 0.47,
    spin: 0.09,
    light: "#fff3d9",
    atmo: "#ffe9a8",
    atmoStrength: 0.45,
    initialRot: 0.4,
  },
  uranus: {
    base: TEX + "2k_uranus.webp",
    fallback: "#9ad8e0",
    radius: 1,
    cameraZ: 4.4,
    tiltZ: 0.28,
    spin: 0.065,
    light: "#eafcff",
    atmo: "#9be9f5",
    atmoStrength: 0.65,
    initialRot: 0.2,
  },
  neptune: {
    base: TEX + "2k_neptune.webp",
    fallback: "#3556c9",
    radius: 1,
    cameraZ: 4.4,
    tiltZ: 0.3,
    spin: 0.07,
    light: "#e8f0ff",
    atmo: "#5a86ff",
    atmoStrength: 0.7,
    initialRot: 0.35,
  },
  pluto: {
    base: TEX + "2k_pluto.webp",
    fallback: "#b89a7f",
    radius: 0.82,
    cameraZ: 4.85,
    tiltZ: 0.3,
    spin: 0.032,
    light: "#fff8ff",
    atmo: "#d9b99a",
    atmoStrength: 0.34,
    // Show Pluto's bright icy heart (Tombaugh Regio).
    initialRot: -1.9,
  },
};

/** Realistic slow-rotating planet rendered with Three.js (one canvas per planet). */
function PlanetCanvas({ planet, className = "", motion = true }: { planet: PlanetKey; className?: string; motion?: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const motionRef = useRef(motion);
  const controlRef = useRef<((enabled: boolean) => void) | null>(null);
  useEffect(() => { motionRef.current = motion; controlRef.current?.(motion); }, [motion]);
  // Real texture poster: shows immediately on first paint and on refresh,
  // and stays as a permanent fallback if WebGL is unavailable.
  const [ready, setReady] = useState(false);
  const poster = SPEC[planet].base;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let started = false;
    let visible = true;
    let running = false;
    let raf = 0;
    let last = 0;
    let elapsed = 0;
    let renderer: import("three").WebGLRenderer | null = null;
    let resizeObs: ResizeObserver | null = null;
    let io: IntersectionObserver | null = null;
    const disposeFns: Array<() => void> = [];
    const isMobile =
      window.matchMedia("(max-width: 768px)").matches ||
      (navigator.hardwareConcurrency ?? 8) <= 4;
    // Mobile uses the shaded, animated texture globe without creating GPU contexts.
    if (isMobile) return;
    const spec = SPEC[planet];

    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const boot = async () => {
      if (started || disposed) return;
      started = true;
      try {
        const THREE = await import("three");
        if (disposed) return;

        renderer = new THREE.WebGLRenderer({
          antialias: !isMobile,
          alpha: true,
          powerPreference: "low-power",
        });
        renderer.setClearColor(0x000000, 0);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";
        renderer.domElement.style.display = "block";
        renderer.domElement.setAttribute("aria-hidden", "true");
        // Never let the WebGL canvas block clicks on the planet button.
        renderer.domElement.style.pointerEvents = "none";
        host.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
        camera.position.set(0, 0, spec.cameraZ);

        // Lighting: one soft warm key light, cool ambient, subtle rim light.
        const key = new THREE.DirectionalLight(new THREE.Color(spec.light), 2.7);
        key.position.set(4.2, 2.4, 3.6);
        scene.add(key);
        const ambient = new THREE.AmbientLight(new THREE.Color("#33446e"), 0.55);
        scene.add(ambient);
        const rim = new THREE.DirectionalLight(new THREE.Color("#7fa6ff"), 0.55);
        rim.position.set(-4, -1.5, -2.5);
        scene.add(rim);

        const textureCache = new Map<string, Promise<import("three").Texture | null>>();
        const loadTex = (url: string, srgb = true) => {
          const hit = textureCache.get(url);
          if (hit) return hit;
          const p = new Promise<import("three").Texture | null>((resolve) => {
            new THREE.TextureLoader().load(
              url,
              (t) => {
                if (disposed) {
                  t.dispose();
                  resolve(null);
                  return;
                }
                if (srgb) t.colorSpace = THREE.SRGBColorSpace;
                t.anisotropy = Math.min(4, renderer!.capabilities.getMaxAnisotropy());
                t.wrapS = THREE.RepeatWrapping;
                resolve(t);
              },
              undefined,
              () => resolve(null),
            );
          });
          textureCache.set(url, p);
          return p;
        };

        const [baseTex, cloudTex, nightTex] = await Promise.all([
          loadTex(spec.base),
          spec.clouds ? loadTex(spec.clouds, false) : Promise.resolve(null),
          spec.night ? loadTex(spec.night) : Promise.resolve(null),
        ]);
        if (disposed) return;

        const root = new THREE.Group();
        root.rotation.z = spec.tiltZ;
        scene.add(root);

        const seg = isMobile ? 40 : 56;
        const sphereGeo = new THREE.SphereGeometry(spec.radius, seg, Math.round(seg * 0.75));
        const baseMat = new THREE.MeshStandardMaterial({
          map: baseTex,
          color: baseTex ? 0xffffff : new THREE.Color(spec.fallback),
          roughness: planet === "earth" ? 0.78 : 0.92,
          metalness: 0,
          emissive: nightTex ? new THREE.Color("#ffffff") : new THREE.Color("#000000"),
          emissiveMap: nightTex,
          emissiveIntensity: nightTex ? 0.42 : 0,
        });
        const body = new THREE.Mesh(sphereGeo, baseMat);
        root.add(body);

        let clouds: import("three").Mesh | null = null;
        if (cloudTex) {
          const cloudGeo = new THREE.SphereGeometry(spec.radius * 1.012, seg, Math.round(seg * 0.75));
          const cloudMat = new THREE.MeshStandardMaterial({
            alphaMap: cloudTex,
            transparent: true,
            opacity: 0.72,
            depthWrite: false,
            roughness: 1,
            metalness: 0,
            color: new THREE.Color("#ffffff"),
          });
          clouds = new THREE.Mesh(cloudGeo, cloudMat);
          root.add(clouds);
          disposeFns.push(() => {
            cloudGeo.dispose();
            cloudMat.dispose();
          });
        }

        // Thin atmospheric rim / soft glow for each body.
        const atmoGeo = new THREE.SphereGeometry(spec.radius * (planet === "saturn" ? 1.06 : 1.07), 24, 16);
        const atmoMat = new THREE.ShaderMaterial({
          uniforms: { uColor: { value: new THREE.Color(spec.atmo) }, uStrength: { value: spec.atmoStrength } },
          vertexShader: `varying vec3 vNormal; void main(){ vNormal = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: `uniform vec3 uColor; uniform float uStrength; varying vec3 vNormal; void main(){ float rim = pow(clamp(0.74 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 2.6); gl_FragColor = vec4(uColor, 1.0) * clamp(rim * uStrength, 0.0, 1.0); }`,
          side: THREE.BackSide,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
        });
        const atmo = new THREE.Mesh(atmoGeo, atmoMat);
        root.add(atmo);
        disposeFns.push(() => {
          atmoGeo.dispose();
          atmoMat.dispose();
        });

        let ringTex: import("three").CanvasTexture | null = null;
        if (spec.ring) {
          // Procedural radial ring texture: natural transparency, fine bands and
          // the Cassini division. Avoids flat opaque ring discs.
          const rc = document.createElement("canvas");
          rc.width = 512;
          rc.height = 8;
          const rg = rc.getContext("2d");
          if (rg) {
            const img = rg.createImageData(512, 8);
            const smooth = (a: number, b: number, x: number) => {
              const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
              return t * t * (3 - 2 * t);
            };
            for (let x = 0; x < 512; x++) {
              const t = x / 511;
              // Clear ring zones: C ring (faint) → B ring (bright) → Cassini gap → A ring (medium) → fade.
              let alpha = smooth(0, 0.035, t) * (1 - smooth(0.95, 1, t));
              if (t < 0.2) alpha *= 0.28 + 0.18 * Math.sin(t * 70);
              else if (t < 0.58) alpha *= 0.78 + 0.14 * Math.sin(t * 150 + 0.4);
              else if (t < 0.66) alpha *= 0.05;
              else if (t < 0.86) alpha *= 0.5 + 0.16 * Math.sin(t * 130 + 1.1);
              else alpha *= 0.24;
              if (t > 0.83 && t < 0.85) alpha *= 0.15; // Encke-like thin gap
              // Fine ringlets (deterministic, visible at small size).
              alpha *= 0.74 + 0.26 * Math.sin(t * 210 + Math.sin(t * 37) * 1.6);
              alpha = Math.max(0, Math.min(0.86, alpha));
              const band = 0.86 + 0.14 * Math.sin(t * 96 + 0.9);
              const r0 = Math.round(236 * band);
              const g0 = Math.round(216 * band);
              const b0 = Math.round(172 * band);
              for (let y = 0; y < 8; y++) {
                const i = (y * 512 + x) * 4;
                img.data[i] = r0;
                img.data[i + 1] = g0;
                img.data[i + 2] = b0;
                img.data[i + 3] = Math.round(alpha * 255);
              }
            }
            rg.putImageData(img, 0, 0);
          }
          ringTex = new THREE.CanvasTexture(rc);
          ringTex.colorSpace = THREE.SRGBColorSpace;
          ringTex.wrapS = THREE.ClampToEdgeWrapping;
          ringTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

          const inner = spec.radius * 1.22;
          const outer = spec.radius * 2.05;
          const ringGeo = new THREE.RingGeometry(inner, outer, isMobile ? 64 : 96, 1);
          const pos = ringGeo.attributes.position;
          const uv = ringGeo.attributes.uv;
          const v = new THREE.Vector3();
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i);
            const t = (v.length() - inner) / (outer - inner);
            uv.setXY(i, Math.min(1, Math.max(0, t)), 0.5);
          }
          const ringMat = new THREE.MeshStandardMaterial({
            map: ringTex,
            transparent: true,
            side: THREE.DoubleSide,
            roughness: 1,
            metalness: 0,
            depthWrite: false,
            opacity: 0.96,
          });
          const ring = new THREE.Mesh(ringGeo, ringMat);
          // Perspective tilt: ellipse near horizontal, slanted by the planet's axial tilt.
          ring.rotation.x = Math.PI / 2 - 0.42;
          ring.rotation.z = 0.16;
          root.add(ring);
          disposeFns.push(() => {
            ringGeo.dispose();
            ringMat.dispose();
          });
        }

        disposeFns.push(() => {
          sphereGeo.dispose();
          baseMat.dispose();
          baseTex?.dispose();
          cloudTex?.dispose();
          nightTex?.dispose();
          ringTex?.dispose();
        });

        const resize = () => {
          if (!renderer) return;
          const rect = host.getBoundingClientRect();
          const s = Math.max(1, Math.floor(Math.min(rect.width, rect.height)));
          renderer.setSize(s, s, false);
          camera.aspect = 1;
          camera.updateProjectionMatrix();
        };
        resize();
        resizeObs = new ResizeObserver(resize);
        resizeObs.observe(host);

        const render = (dt: number) => {
          if (dt > 0) {
            body.rotation.y += spec.spin * dt * 1.2;
            if (clouds) clouds.rotation.y += (spec.cloudSpin ?? spec.spin) * dt * 1.2;
          }
          renderer!.render(scene, camera);
        };

        const loop = (now: number) => {
          if (!running) return;
          const minDelta = 1000 / 30;
          if (now - last >= minDelta) {
            const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
            last = now;
            elapsed += dt;
            render(dt);
          }
          raf = requestAnimationFrame(loop);
        };
        const start = () => {
          if (running || !motionRef.current || !visible || document.hidden) return;
          running = true;
          last = 0;
          raf = requestAnimationFrame(loop);
        };

        // First frame at a pleasant angle (Jupiter shows its Great Red Spot).
        body.rotation.y = spec.initialRot;
        render(0);
        if (!disposed) setReady(true);
        controlRef.current = enabled => { if (enabled) start(); else stop(); };
        if (motionRef.current) start();

        const onVis = () => {
          if (document.hidden) stop();
          else if (visible) start();
        };
        document.addEventListener("visibilitychange", onVis);
        disposeFns.push(() => document.removeEventListener("visibilitychange", onVis));

        // Keep the loop paused while the planet is scrolled out of view (the
        // one-shot observer above is disconnected once boot starts).
        if (typeof IntersectionObserver !== "undefined") {
          io = new IntersectionObserver(
            (entries) => {
              visible = entries[0]?.isIntersecting ?? true;
              if (visible && !document.hidden) start();
              else stop();
            },
            { threshold: 0.01 },
          );
          io.observe(host);
        }
      } catch {
        // WebGL not available: release whatever was created and keep the CSS
        // fallback orb. Nothing half-initialised may stay in the DOM.
        try {
          renderer?.dispose();
          renderer?.forceContextLoss();
          renderer?.domElement?.remove();
        } catch {}
        renderer = null;
      }
    };

    // Only create the WebGL scene when the planet is close to the viewport.
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            io?.disconnect();
            io = null;
            void boot();
          }
        },
        { rootMargin: "80px" },
      );
      io.observe(host);
    } else {
      void boot();
    }

    return () => {
      disposed = true;
      controlRef.current = null;
      stop();
      resizeObs?.disconnect();
      io?.disconnect();
      for (const fn of disposeFns) {
        try {
          fn();
        } catch {}
      }
      if (renderer) {
        try {
          renderer.dispose();
          renderer.forceContextLoss();
          renderer.domElement.remove();
        } catch {}
        renderer = null;
      }
    };
  }, [planet]);

  return (
    <div
      ref={hostRef}
      data-ready={ready ? "true" : "false"}
      data-motion={motion ? "on" : "off"}
      className={className || undefined}
      style={
        ready
          ? { backgroundColor: "transparent" }
          : {
              backgroundColor: SPEC[planet].fallback,
              backgroundImage: `url("${poster}")`,
              backgroundSize: "cover",
              backgroundPosition: "center",
              backgroundRepeat: "no-repeat",
            }
      }
    />
  );
}

// Props are primitives (planet key + class), so the 9 planet canvases never
// need to re-render when unrelated dashboard state changes.
export default memo(PlanetCanvas);
