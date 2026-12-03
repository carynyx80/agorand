"use client";
import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { type Group, MathUtils, Path, Shape, type Mesh } from "three";
import { PIECES } from "./logo";
/** Minimal parser for our own path data (M, L, H, V, C, Z, absolute). */
function toShape(d: string): Shape {
  const s = new Shape(), t = d.match(/[MLHVCZ]|-?\d+(\.\d+)?/g) ?? [];
  let i = 0, cmd = "M", x = 0, y = 0;
  const n = () => Number(t[i++]), X = (v: number) => (v - 512) / 260, Y = (v: number) => (506 - v) / 260;
  while (i < t.length) {
    if (/[A-Z]/.test(t[i] ?? "")) cmd = t[i++] ?? "Z";
    if (cmd === "Z") break;
    if (cmd === "M") { x = n(); y = n(); s.moveTo(X(x), Y(y)); cmd = "L"; }
    else if (cmd === "L") { x = n(); y = n(); s.lineTo(X(x), Y(y)); }
    else if (cmd === "H") { x = n(); s.lineTo(X(x), Y(y)); }
    else if (cmd === "V") { y = n(); s.lineTo(X(x), Y(y)); }
    else { const a = [n(), n(), n(), n(), n(), n()] as const; x = a[4]; y = a[5]; s.bezierCurveTo(X(a[0]), Y(a[1]), X(a[2]), Y(a[3]), X(x), Y(y)); }
  }
  return s;
}
function Token() {
  const g = useRef<Group>(null), dot = useRef<Mesh>(null);
  const shapes = useMemo(() => PIECES.map(toShape), []);
  const ring = useMemo(() => { const s = new Shape(); s.absarc(0, 0, 2.02, 0, Math.PI * 2); const h = new Path(); h.absarc(0, 0, 1.82, 0, Math.PI * 2, true); s.holes.push(h); return s; }, []);
  useFrame(({ pointer, clock }, dt) => {
    if (!g.current || !dot.current) return;
    const t = clock.elapsedTime;
    g.current.rotation.y = MathUtils.damp(g.current.rotation.y, pointer.x * 0.9 + Math.sin(t * 0.5) * 0.35, 4, dt);
    g.current.rotation.x = MathUtils.damp(g.current.rotation.x, -pointer.y * 0.6 + Math.sin(t * 0.7) * 0.08, 4, dt);
    g.current.position.y = Math.sin(t) * 0.08;
    dot.current.position.set(Math.cos(t * 0.9) * 2.35, Math.sin(t * 0.9) * 1.1, Math.sin(t * 0.9) * 1.5);
  });
  const bevel = { bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 24 };
  return (
    <group ref={g}>
      <mesh rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[1.86, 1.86, 0.22, 72]} /><meshPhysicalMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={0.22} roughness={0.25} clearcoat={1} /></mesh>
      <mesh position={[0, 0, -0.16]}><extrudeGeometry args={[ring, { ...bevel, depth: 0.32 }]} /><meshPhysicalMaterial color="#ff6a00" roughness={0.22} metalness={0.25} clearcoat={1} /></mesh>
      {[0, Math.PI].map((r) => <group key={r} rotation={[0, r, 0]} scale={1.05}><mesh position={[0, 0, 0.1]}><extrudeGeometry args={[shapes, { ...bevel, depth: 0.12 }]} /><meshPhysicalMaterial color="#ff5a00" roughness={0.25} clearcoat={1} /></mesh></group>)}
      <mesh ref={dot}><sphereGeometry args={[0.16, 32, 32]} /><meshStandardMaterial color="#c6f432" emissive="#a6d400" emissiveIntensity={0.6} /></mesh>
    </group>
  );
}
export default function Orb() {
  return <Canvas dpr={[1, 1.6]} camera={{ position: [0, 0, 6.4], fov: 42 }} gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }} aria-hidden>
    <ambientLight intensity={1.5} /><directionalLight position={[4, 5, 6]} intensity={2.6} /><directionalLight position={[-5, -2, 3]} intensity={1.1} color="#ffb27a" /><Token />
  </Canvas>;
}
