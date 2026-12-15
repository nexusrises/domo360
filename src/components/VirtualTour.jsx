import React, { useState, useEffect, useRef, Suspense, Component } from 'react';
import { createPortal } from 'react-dom';
import { Canvas, useLoader, useThree, useFrame } from '@react-three/fiber';
import { OrbitControls, Html } from '@react-three/drei';
import * as THREE from 'three';
import {
  ArrowRight,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Compass,
  HelpCircle,
  Info,
  Sparkles,
  Edit,
  Camera,
  Play,
  Volume2,
  Briefcase,
  Eye,
  ShoppingCart,
  Home,
  Link,
  Map,
  Plus,
  Minus,
  Sun,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { tourData } from '../data/tourData';
import { fetchLotesFromSheets, getColorForEstado } from '../services/googleSheets';
import Polygon3D from './Polygon3D';
import { bindZoomSafePointerEvents } from '../utils/canvasEvents';

// Carga bajo demanda (Code-Splitting) automática de cualquier tour .json en public/tours/
// Cada propiedad descarga únicamente su propio .json (escalable a 100+ propiedades futuras sin inflar el JS inicial).
const tourLoaders = import.meta.glob('../../public/tours/*.json');
const TOUR_LOADERS = {};
const LOADED_TOURS_CACHE = {};

Object.entries(tourLoaders).forEach(([filePath, loader]) => {
  const match = filePath.match(/\/([^/]+)\.json$/);
  if (match && match[1]) {
    TOUR_LOADERS[match[1]] = loader;
  }
});

const resolveAssetUrl = (imgPath) => {
  if (!imgPath) return '';
  if (imgPath.startsWith('http') || imgPath.startsWith('data:')) return imgPath;
  return `${import.meta.env.BASE_URL.replace(/\/$/, '')}${imgPath}`;
};

const getInitialTour = (id) => {
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    const saved = localStorage.getItem(`nexus_tour_data_${id}`);
    if (saved && saved !== 'undefined') {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && Object.keys(parsed).length > 0) return parsed;
      } catch (e) {}
    }
  }
  return LOADED_TOURS_CACHE[id] || (id === 'home' ? tourData : null);
};

class ViewerErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center bg-slate-950 text-slate-300 p-6 text-center gap-3">
          <p className="text-sm font-bold text-white">No se pudo cargar la escena 360°</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="px-4 py-2 rounded-xl bg-[#ea580c] text-white text-xs font-bold cursor-pointer hover:bg-[#c2410c] transition"
          >
            Reintentar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// Map of icons for hotspots
const IconMap = {
  ArrowRight,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Camera,
  Info,
  HelpCircle,
  Play,
  Volume2,
  Briefcase,
  Compass,
  MapPin: Compass, // Fallback mapping
  Sparkles,
  Eye,
  ShoppingCart,
  Home,
  Link,
  Map
};

// CSS Filter & Color Calibration mapping
const getFilterCss = (filtro, colorSettings) => {
  const settings = colorSettings || (typeof filtro === 'object' ? filtro : null);
  const filterKey = typeof filtro === 'string' ? filtro : (settings?.preset || 'normal');

  let baseFilter = '';
  switch (filterKey) {
    case 'interior_luminoso':
    case 'bright':
      baseFilter = 'brightness(1.12) contrast(1.06) saturate(1.15)';
      break;
    case 'drone_cielo_azul':
    case 'vivid':
      baseFilter = 'contrast(1.18) saturate(1.28) brightness(1.03) hue-rotate(-5deg)';
      break;
    case 'atardecer_dorado':
    case 'warm':
      baseFilter = 'sepia(28%) saturate(1.3) contrast(1.1) brightness(1.03)';
      break;
    case 'hdr_arquitectura':
    case 'hdr':
      baseFilter = 'contrast(1.22) saturate(1.22) brightness(1.06)';
      break;
    case 'cold':
      baseFilter = 'hue-rotate(18deg) saturate(1.15) contrast(1.08) brightness(1.02)';
      break;
    case 'blanco_negro':
    case 'grayscale':
      baseFilter = 'grayscale(100%) contrast(1.25)';
      break;
    default:
      baseFilter = '';
  }

  if (settings && (settings.brillo !== undefined || settings.contraste !== undefined || settings.saturacion !== undefined || settings.temperatura !== undefined)) {
    const bVal = (settings.brillo ?? 100) / 100;
    const cVal = (settings.contraste ?? 100) / 100;
    const sVal = (settings.saturacion ?? 100) / 100;
    const temp = settings.temperatura ?? 0;
    
    let tempFilter = '';
    if (temp > 0) {
      tempFilter = `sepia(${temp * 0.5}%)`;
    } else if (temp < 0) {
      tempFilter = `hue-rotate(${temp * 0.6}deg)`;
    }

    const sliderFilters = `brightness(${bVal}) contrast(${cVal}) saturate(${sVal}) ${tempFilter}`.trim();
    if (!baseFilter) return sliderFilters || 'none';
    return `${baseFilter} ${sliderFilters}`.trim();
  }

  return baseFilter || 'none';
};

// Controlador de zoom real para visor 360° usando FOV (Field of View)
function FovZoomController() {
  const { camera, gl } = useThree();
  const fovRef = useRef(camera.fov);

  useEffect(() => {
    const canvas = gl.domElement;

    const handleWheel = (e) => {
      e.preventDefault();
      fovRef.current += e.deltaY * 0.05;
      fovRef.current = Math.max(35, Math.min(85, fovRef.current));
      camera.fov = fovRef.current;
      camera.updateProjectionMatrix();
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [camera, gl]);

  return null;
}

// Controlador de orientación de brújula en tiempo real para el Norte Magnético
function CompassController({ controlsRef, compassRef, northOffset = 0 }) {
  useFrame((state) => {
    const controls = controlsRef?.current || state.controls;
    if (controls && compassRef.current) {
      const azimuth = controls.getAzimuthalAngle() || 0;
      // Convertir azimut a grados (0 a 360)
      const azimuthDeg = (azimuth * 180) / Math.PI;
      const rotation = azimuthDeg - northOffset;
      compassRef.current.style.transform = `rotate(${rotation}deg)`;
    }
  });

  return null;
}

// Componente para la esfera 3D con textura panorámica equirrectangular
function PanoramaSphere({ imagePath, onPointerDown, onReady }) {
  const texture = useLoader(THREE.TextureLoader, imagePath);

  // Configurar filtros de textura para alta resolución y fluidez sin difuminado
  useEffect(() => {
    if (texture) {
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      texture.colorSpace = THREE.SRGBColorSpace; // Calibración de color sRGB nativo sin oscurecimiento
      texture.needsUpdate = true;
      if (onReady) onReady(imagePath);
    }
  }, [texture, imagePath, onReady]);

  return (
    <mesh scale={[-1, 1, 1]} onPointerDown={onPointerDown}>
      <sphereGeometry args={[500, 60, 40]} />
      <meshBasicMaterial map={texture} side={THREE.BackSide} />
    </mesh>
  );
}

// Componente para manejar la rotación y escala compensada por zoom de cada hotspot
function HotspotGroup({ posicion, posicionTipo, inclinacion, rotacion, escalaZoom, escala, children }) {
  const groupRef = useRef();

  useFrame((state) => {
    if (!groupRef.current) return;
    const node = groupRef.current;

    // 1. Orientación según el tipo
    if (posicionTipo === 'piso') {
      const [x, y, z] = posicion || [0, 0, -20];
      const radialYaw = Math.atan2(x, z);
      const userInclRad = ((inclinacion || 0) * Math.PI) / 180;
      node.rotation.set(-Math.PI / 2, 0, radialYaw + userInclRad + Math.PI);

      // Aplicar inclinación en el eje local X (inclinación frontal/cabeceo)
      if (rotacion) {
        node.rotateX((rotacion * Math.PI) / 180);
      }
    } else if (posicionTipo === 'muro') {
      const [x, y, z] = posicion || [0, 0, -20];
      const radialYaw = Math.atan2(x, z);

      // Muro: Mantiene la perpendicularidad con el piso (se queda sujeto al eje Y vertical)
      // Rotamos horizontalmente para encarar la cámara, pero sin inclinación en X
      node.rotation.set(0, radialYaw + Math.PI, 0);

      // Inclinación opcional del usuario en el eje Z local (como un cuadro torcido)
      if (inclinacion) {
        node.rotateZ((inclinacion * Math.PI) / 180);
      }
    } else {
      // 2D (Billboard clásico: mira directamente a la cámara en todos los ejes)
      const [x, y, z] = posicion || [0, 0, -20];
      const distHorizontal = Math.sqrt(x * x + z * z);
      if (distHorizontal < 2.0) {
        node.up.set(0, 0, 1);
      } else {
        node.up.set(0, 1, 0);
      }
      // En lugar de mirar rígidamente al origen 0,0,0, mira dinámicamente a la posición
      // de la cámara activa en tiempo real para asegurar una perpendicularidad perfecta
      node.lookAt(state.camera.position);

      // Rotar sobre su eje Z local (Giro/Roll)
      if (inclinacion) {
        node.rotateZ((inclinacion * Math.PI) / 180);
      }
      // Rotar sobre su eje X local (Inclinación frontal/Pitch)
      if (rotacion) {
        node.rotateX((rotacion * Math.PI) / 180);
      }
    }

    // 2. Control de escala (escalaZoom === true mantiene tamaño constante frente al zoom)
    const isTransform = (posicionTipo === 'piso' || posicionTipo === 'muro');
    const baseScale = escala ?? 1.0;

    if (isTransform && escalaZoom === false) {
      const currentFovRad = (state.camera.fov * Math.PI) / 360;
      const baseFovRad = (75 * Math.PI) / 360;
      const zoomFactor = Math.tan(currentFovRad) / Math.tan(baseFovRad);
      node.scale.setScalar(baseScale * zoomFactor);
    } else {
      node.scale.setScalar(baseScale);
    }
  });

  return (
    <group ref={groupRef} position={posicion || [0, 0, -20]}>
      {children}
    </group>
  );
}

// Funciones de formateo para precio y área
const formatPrecio = (val) => {
  if (!val) return '';
  const clean = String(val).trim();
  if (/^\d+(\.\d+)?$/.test(clean)) {
    return `S/. ${clean}`;
  }
  return clean;
};

const formatArea = (val) => {
  if (!val) return '';
  const clean = String(val).trim();
  if (/^\d+(\.\d+)?$/.test(clean)) {
    return `${clean} m²`;
  }
  return clean;
};

// Función para calcular la extrusión multicapa de volumen 3D, dirección angular y contorno nítido
const build3DTextShadow = ({ volumen3D = 0, direccion3D = 45, colorCanto = '#020617', strokeGrosor = 0, colorStroke = '#000000', sombra = true }) => {
  const shadows = [];
  const vol = Number(volumen3D) || 0;
  const stroke = Number(strokeGrosor) || 0;
  const angleDeg = Number(direccion3D ?? 45);
  const angleRad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);

  // 1. Delineado / Contorno nítido (Stroke)
  if (stroke > 0) {
    const sColor = colorStroke || '#000000';
    for (let x = -stroke; x <= stroke; x++) {
      for (let y = -stroke; y <= stroke; y++) {
        if (x !== 0 || y !== 0) {
          shadows.push(`${x}px ${y}px 0 ${sColor}`);
        }
      }
    }
  }

  // 2. Extrusión 3D por capas en profundidad según el ángulo elegido
  if (vol > 0) {
    const cCanto = colorCanto || '#020617';
    for (let i = 1; i <= vol; i++) {
      const offsetX = (i * cosA).toFixed(2);
      const offsetY = (i * sinA).toFixed(2);
      shadows.push(`${offsetX}px ${offsetY}px 0 ${cCanto}`);
    }
  }

  // 3. Sombra difusa proyectada en la misma dirección
  if (sombra) {
    const offsetDist = vol > 0 ? vol + 3 : 4;
    const shadowX = (offsetDist * cosA).toFixed(2);
    const shadowY = (offsetDist * sinA).toFixed(2);
    const blurRadius = (offsetDist * 1.5).toFixed(1);
    shadows.push(`${shadowX}px ${shadowY}px ${blurRadius}px rgba(0, 0, 0, 0.75)`);
  }

  return shadows.length > 0 ? shadows.join(', ') : 'none';
};

// Visualizador de hotspots interactivos y complementos (texto/imagen)
function Hotspot({
  posicion,
  destino,
  texto,
  onNavigate,
  escala,
  inclinacion,
  rotacion,
  tipo,
  color,
  icono,
  colorTexto,
  colorFondo,
  url,
  ancho,
  alto,
  opacidad,
  posicionTipo,
  escalaZoom,
  sombra,
  fondoTransparente,
  negrita,
  cursiva,
  mostrarTextoSiempre,
  fontSize,
  nombreDestino,
  fuente,
  manzana,
  lote,
  estado,
  precio,
  area,
  volumen3D = 0,
  direccion3D = 45,
  colorCanto = '#020617',
  strokeGrosor = 0,
  colorStroke = '#000000'
}) {
  const [showTooltip, setShowTooltip] = useState(false);
  const { camera } = useThree();
  // Ref al div contenedor del HTML para toggling de visibilidad sin re-renders
  const visibilityRef = useRef(null);
  // Vectores reutilizables para evitar alojamiento en cada frame
  const _cameraDir = useRef(new THREE.Vector3());
  const _toPoint = useRef(new THREE.Vector3());

  // Tracking de rotación de la cámara para ocultar tooltip al girar
  const prevCameraRotation = useRef(new THREE.Euler());
  const hasInitializedRotation = useRef(false);

  // Verificar cada frame si el hotspot está frente a la cámara.
  // Si está detrás, ocultarlo via CSS para evitar proyecciones invertidas.
  useFrame((state) => {
    if (!visibilityRef.current) return;
    const [x, y, z] = posicion || [0, 0, -20];
    // Vector forward de la cámara (hacia dónde apunta)
    camera.getWorldDirection(_cameraDir.current);
    // Vector desde la cámara hacia el hotspot
    _toPoint.current.set(
      x - camera.position.x,
      y - camera.position.y,
      z - camera.position.z
    ).normalize();
    // Producto punto: > 0 = frente a la cámara, < 0 = detrás
    const dot = _toPoint.current.dot(_cameraDir.current);
    const isInFront = dot > 0.0;
    visibilityRef.current.style.visibility = isInFront ? 'visible' : 'hidden';
    visibilityRef.current.style.pointerEvents = isInFront ? 'auto' : 'none';

    // Cerrar tooltip automáticamente si el usuario gira o mueve la cámara 360°
    if (showTooltip) {
      if (!hasInitializedRotation.current) {
        prevCameraRotation.current.copy(state.camera.rotation);
        hasInitializedRotation.current = true;
      } else {
        const rotDiffX = Math.abs(state.camera.rotation.x - prevCameraRotation.current.x);
        const rotDiffY = Math.abs(state.camera.rotation.y - prevCameraRotation.current.y);
        const rotDiffZ = Math.abs(state.camera.rotation.z - prevCameraRotation.current.z);
        
        // Umbral de rotación (aprox. 0.17 grados)
        if (rotDiffX > 0.003 || rotDiffY > 0.003 || rotDiffZ > 0.003) {
          setShowTooltip(false);
          hasInitializedRotation.current = false;
        }
      }
    } else {
      hasInitializedRotation.current = false;
    }
  });

  const SelectedIcon = IconMap[icono] || ArrowRight;
  const itemTipo = tipo || 'hotspot';

  const shadowFilter = sombra
    ? 'drop-shadow(0 10px 15px rgba(0,0,0,0.65))'
    : 'none';

  const isTransform = (posicionTipo === 'piso' || posicionTipo === 'muro');
  const currentTransform = isTransform && !showTooltip;
  const distFactor = (!currentTransform && escalaZoom !== false) ? 15 : undefined;

  const wrapperStyle = {
    opacity: opacidad ?? 1.0,
    transform: currentTransform ? undefined : `scale(${escala ?? 1.0}) rotateZ(${inclinacion ?? 0}deg) rotateX(${rotacion ?? 0}deg)`,
    filter: shadowFilter
  };

  return (
    <HotspotGroup
      posicion={posicion}
      posicionTipo={posicionTipo}
      inclinacion={inclinacion}
      rotacion={rotacion}
      escalaZoom={escalaZoom}
      escala={escala}
    >
      <Html
        position={[0, 0, 0]}
        center
        distanceFactor={distFactor}
        transform={currentTransform}
        className={showTooltip ? 'active-hotspot-priority' : ''}
        style={{
          zIndex: showTooltip ? 99999 : 10
        }}
      >
        {/* Contenedor con ref para control de visibilidad sin re-renders */}
        <div ref={visibilityRef} className="flex items-center justify-center w-max">
          {itemTipo === 'hotspot' && (
            <button
              onClick={() => {
                if (destino && destino !== '_self') {
                  onNavigate(destino);
                }
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
              }}
              style={wrapperStyle}
              className={`group relative flex items-center justify-center transition-all duration-300 focus:outline-none ${(destino && destino !== '_self') ? 'cursor-pointer hover:scale-110 active:scale-95' : 'cursor-default'
                }`}
              title={texto}
            >
              {/* Onda de pulso animada exterior */}
              <span
                className="absolute inline-flex h-12 w-12 rounded-full animate-ping"
                style={{ backgroundColor: fondoTransparente ? 'transparent' : (color ? `${color}33` : 'rgba(6, 182, 212, 0.4)') }}
              ></span>

              {/* Anillo exterior premium con degradado */}
              <div
                className="absolute h-10 w-10 rounded-full border backdrop-blur-sm"
                style={{
                  backgroundColor: fondoTransparente ? 'transparent' : (color ? `${color}1a` : 'rgba(6, 182, 212, 0.2)'),
                  borderColor: fondoTransparente ? 'transparent' : (color ? `${color}40` : 'rgba(6, 182, 212, 0.4)')
                }}
              ></div>

              {/* Botón interactivo central */}
              <div
                className="relative flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-white shadow-lg"
                style={{
                  background: color
                    ? `linear-gradient(to top right, ${color}, ${color}dd)`
                    : 'linear-gradient(to top right, #06b6d4, #4f46e5)',
                  boxShadow: `0 0 20px ${color || 'rgba(6, 182, 212, 0.8)'}`
                }}
              >
                <SelectedIcon className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </div>

              {/* Etiqueta de texto (Tooltip) configurable */}
              <div
                className={`absolute bottom-10 border border-white/10 px-2.5 py-1.5 rounded-xl shadow-2xl z-50 pointer-events-none transition-all duration-300 ${mostrarTextoSiempre !== false
                    ? 'scale-100 opacity-100'
                    : 'scale-0 opacity-0 group-hover:scale-100 group-hover:opacity-100 origin-bottom'
                  }`}
                style={{
                  color: colorTexto || '#ffffff',
                  backgroundColor: fondoTransparente ? 'transparent' : (colorFondo || 'rgba(15, 23, 42, 0.9)'),
                  borderColor: fondoTransparente ? 'transparent' : 'rgba(255, 255, 255, 0.1)',
                  fontSize: `${fontSize || 10}px`,
                  whiteSpace: 'pre-line',
                  textAlign: 'center',
                  backdropFilter: fondoTransparente ? 'none' : 'blur(4px)',
                  width: 'max-content',
                  fontWeight: negrita ? 'bold' : 'normal',
                  fontStyle: cursiva ? 'italic' : 'normal',
                  fontFamily: fuente ? `'${fuente}', sans-serif` : "'Montserrat', sans-serif"
                }}
              >
                <span>{texto || (destino === '_self' ? 'Información' : (nombreDestino ? `👉 ${nombreDestino}` : ''))}</span>
              </div>
            </button>
          )}

          {itemTipo === 'texto' && (
            <div
              style={wrapperStyle}
              className="group relative flex items-center justify-center transition-all duration-300"
            >
              <div
                style={{
                  color: colorTexto || '#ffffff',
                  backgroundColor: fondoTransparente ? 'transparent' : (colorFondo || 'rgba(15, 23, 42, 0.85)'),
                  boxShadow: (!fondoTransparente && sombra) ? '0 12px 24px rgba(0,0,0,0.5)' : 'none',
                  transform: isTransform ? `scale(${escala ?? 1.0})` : undefined,
                  fontSize: `${fontSize || 14}px`,
                  fontWeight: negrita !== false ? 'bold' : 'normal',
                  fontStyle: cursiva ? 'italic' : 'normal',
                  whiteSpace: 'pre-line',
                  textAlign: 'center',
                  width: 'max-content',
                  fontFamily: fuente ? `'${fuente}', sans-serif` : "'Montserrat', sans-serif",
                  textShadow: build3DTextShadow({
                    volumen3D: volumen3D || (isTransform ? 4 : 0),
                    direccion3D: direccion3D ?? 45,
                    colorCanto: colorCanto || '#020617',
                    strokeGrosor: strokeGrosor ?? (isTransform ? 1 : 0),
                    colorStroke: colorStroke || '#000000',
                    sombra
                  }),
                  letterSpacing: (volumen3D > 0 || isTransform) ? '0.05em' : 'normal'
                }}
                className={`flex items-center justify-center gap-2 select-none ${
                  fondoTransparente 
                    ? 'p-1' 
                    : 'px-4 py-2.5 rounded-2xl border border-white/10 backdrop-blur-md'
                }`}
              >
                {!fondoTransparente && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse"></span>}
                <span className="inline-block">{texto}</span>
              </div>
            </div>
          )}

          {itemTipo === 'imagen' && (
            <div
              style={wrapperStyle}
              className="group relative flex items-center justify-center transition-all duration-300"
            >
              <div
                style={{
                  width: `${ancho || 200}px`,
                  height: `${alto || 150}px`,
                  boxShadow: sombra ? '0 15px 30px rgba(0,0,0,0.55)' : 'none',
                  transform: isTransform ? `scale(${escala ?? 1.0})` : undefined,
                  backgroundColor: fondoTransparente ? 'transparent' : 'rgb(2, 6, 23)'
                }}
                className="rounded-2xl overflow-hidden border border-white/15 flex flex-col"
              >
                {url ? (
                  <img src={url ? (url.startsWith('http') || url.startsWith('data:') ? url : `${import.meta.env.BASE_URL.replace(/\/$/, "")}${url}`) : ''} alt="Complemento" className="w-full h-full object-cover pointer-events-none" />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-[10px] text-gray-500 p-4 text-center">
                    <span>Sin imagen</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {itemTipo === 'lote' && (
            <div 
              style={{ ...wrapperStyle, zIndex: showTooltip ? 9999 : 10 }}
              className={`group relative flex items-center justify-center transition-all duration-300 ${
                showTooltip ? 'z-50' : 'z-10'
              }`}
              onPointerDown={(e) => {
                e.stopPropagation();
                setShowTooltip(!showTooltip);
              }}
              onMouseEnter={() => {
                if (window.matchMedia('(hover: hover)').matches) {
                  setShowTooltip(true);
                }
              }}
              onMouseLeave={() => {
                if (window.matchMedia('(hover: hover)').matches) {
                  setShowTooltip(false);
                }
              }}
            >
              {/* Anillo exterior premium con degradado */}
              <div
                className="absolute h-10 w-10 rounded-full border backdrop-blur-sm bg-black/10 border-white/40"
              ></div>

              {/* Botón interactivo central con el color de su estado */}
              <div
                className="relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-white font-black text-xs shadow-lg font-sans"
                style={{
                  background: color || '#22c55e',
                  boxShadow: `0 0 15px ${color || '#22c55e'}`
                }}
              >
                {lote || '1'}
              </div>

              {/* Etiqueta de texto (Tooltip) */}
              <div
                className={`absolute bottom-10 border border-white/10 px-2.5 py-1.5 rounded-xl shadow-2xl z-50 pointer-events-none transition-all duration-300 origin-bottom bg-slate-900/95 text-white font-mono text-[9px] w-max text-center backdrop-blur-sm ${
                  showTooltip ? 'scale-100 opacity-100' : 'scale-0 opacity-0'
                }`}
              >
                <strong>Mz {manzana || 'A'} - Lote {lote || '1'}</strong>
                <span className="block text-[8px] mt-0.5" style={{ color: color }}>
                  ● {estado || 'Disponible'}
                </span>
                {precio && <span className="block text-[8px] text-gray-300 mt-0.5">{formatPrecio(precio)}</span>}
                {area && <span className="block text-[8px] text-gray-400 mt-0.5">{formatArea(area)}</span>}
              </div>
            </div>
          )}

          {itemTipo === 'manzana' && (
            <div 
              style={{ 
                color: colorTexto || '#ffffff',
                backgroundColor: colorFondo || '#3b82f6',
                boxShadow: sombra ? '0 10px 20px rgba(0,0,0,0.45)' : 'none',
                transform: isTransform ? `scale(${escala ?? 1.0})` : undefined,
                fontSize: `${fontSize || 13}px`,
                fontWeight: negrita !== false ? 'bold' : 'normal',
                fontStyle: cursiva ? 'italic' : 'normal',
                opacity: opacidad ?? 1.0,
                scale: escala ?? 1.0,
                fontFamily: fuente ? `'${fuente}', sans-serif` : "'Montserrat', sans-serif"
              }}
              className="px-3.5 py-1.5 rounded-full border border-white/20 backdrop-blur-sm flex items-center justify-center font-bold tracking-wide uppercase w-max select-none pointer-events-auto transition-all duration-300"
            >
              <span>{texto || 'MZ'}</span>
            </div>
          )}
        </div>
      </Html>
    </HotspotGroup>
  );
}

// Fallback de carga premium mientras se descarga la textura equirrectangular
function LoaderFallback() {
  return (
    <Html center>
      <div className="flex flex-col items-center justify-center bg-slate-950/90 border border-cyan-500/20 backdrop-blur-lg px-8 py-6 rounded-3xl text-center shadow-2xl min-w-[260px]">
        <div className="relative flex items-center justify-center w-16 h-16 mb-4">
          <div className="absolute w-full h-full border-4 border-cyan-500/20 rounded-full"></div>
          <div className="absolute w-full h-full border-4 border-t-cyan-400 rounded-full animate-spin"></div>
          <Compass className="w-6 h-6 text-cyan-400 animate-pulse" />
        </div>
        <h4 className="text-white font-bold text-sm tracking-wide uppercase">Cargando Entorno 3D</h4>
        <p className="text-gray-400 text-xs mt-1">Renderizando texturas en tiempo real...</p>
      </div>
    </Html>
  );
}

// Componente de R3F para orientar la cámara al heading de la escena activa usando useFrame para evitar race conditions
function HeadingController({ heading, activeSceneKey, controlsRef }) {
  const { camera } = useThree();
  const hasOriented = useRef(false);

  useEffect(() => {
    hasOriented.current = false;
  }, [activeSceneKey, heading?.x, heading?.y]);

  useFrame((state) => {
    const controls = controlsRef?.current || state.controls;
    if (!hasOriented.current && controls) {
      const h = heading || { x: 0, y: 0 };
      const azimuth = (h.y * Math.PI) / 180;
      const polar = (h.x * Math.PI) / 180 + Math.PI / 2;

      const radius = 0.1;
      camera.position.x = radius * Math.sin(polar) * Math.sin(azimuth);
      camera.position.y = radius * Math.cos(polar);
      camera.position.z = radius * Math.sin(polar) * Math.cos(azimuth);
      camera.lookAt(0, 0, 0);

      controls.target.set(0, 0, 0);
      controls.update();
      hasOriented.current = true;
    }
  });

  return null;
}

export default function VirtualTour({
  isExpanded: propIsExpanded,
  setIsExpanded: propSetIsExpanded,
  tourId = 'home',
  autoRotate = true,
  showThumbnails = true,
  conectarSheets = false,
  placeholderImage = ''
}) {
  const [localIsExpanded, localSetIsExpanded] = useState(false);
  const isExpanded = propIsExpanded !== undefined ? propIsExpanded : localIsExpanded;
  const setIsExpanded = propSetIsExpanded !== undefined ? propSetIsExpanded : localSetIsExpanded;

  const [scenes, setScenes] = useState(() => {
    const init = getInitialTour(tourId);
    return init || {};
  });
  const [activeSceneKey, setActiveSceneKey] = useState(() => {
    const init = getInitialTour(tourId);
    return init ? (Object.keys(init)[0] || '__loading__') : '__loading__';
  });

  const activeScene = scenes[activeSceneKey] || { nombre: '', imagen: '', hotspots: [], heading: { x: 0, y: 0 }, filtro: 'normal' };
  const displayImage = resolveAssetUrl(activeScene.imagen);

  // Estado para verificar si la textura panorámica inicial ya está lista y registro de URLs en caché
  const [imageLoaded, setImageLoaded] = useState(false);
  const [cachedUrls, setCachedUrls] = useState(() => new Set());
  const cachedUrlsRef = useRef(new Set());

  const markUrlCached = React.useCallback((url) => {
    if (!url) return;
    if (!cachedUrlsRef.current.has(url)) {
      cachedUrlsRef.current.add(url);
      setCachedUrls(new Set(cachedUrlsRef.current));
    }
  }, []);

  const handleSphereReady = React.useCallback((url) => {
    markUrlCached(url);
    setImageLoaded(true);
  }, [markUrlCached]);

  // Reiniciar estado de carga inicial al cambiar de propiedad (tourId)
  useEffect(() => {
    setImageLoaded(false);
  }, [tourId]);

  // Descarga con prioridad MÁXIMA de la escena activa (sin competencia de miniaturas ni escenas secundarias)
  useEffect(() => {
    if (activeSceneKey === '__loading__') return;

    if (!displayImage) {
      setImageLoaded(true);
      return;
    }

    if (cachedUrlsRef.current.has(displayImage)) {
      setImageLoaded(true);
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      markUrlCached(displayImage);
      setImageLoaded(true);
    };

    const img = new Image();
    img.decoding = 'async';
    if ('fetchPriority' in img) {
      img.fetchPriority = 'high';
    }
    img.addEventListener('load', finish);
    img.addEventListener('error', finish);
    img.src = displayImage;

    if (img.complete) {
      finish();
    }

    return () => {
      settled = true;
      img.removeEventListener('load', finish);
      img.removeEventListener('error', finish);
    };
  }, [displayImage, activeSceneKey, markUrlCached]);

  // Cola de precarga ESTRICTAMENTE SECUENCIAL (1 imagen a la vez) y SOLO después de que la 1.ª escena ya está visible
  useEffect(() => {
    if (!imageLoaded || activeSceneKey === '__loading__' || !scenes || typeof window === 'undefined') return;

    const sceneEntries = Object.entries(scenes);
    if (sceneEntries.length <= 1) return;

    const saveData = Boolean(navigator?.connection?.saveData);
    const urlsToPreload = [];

    sceneEntries.forEach(([key, sc]) => {
      if (key === activeSceneKey || !sc?.imagen) return;
      const fullUrl = resolveAssetUrl(sc.imagen);
      if (fullUrl && !cachedUrlsRef.current.has(fullUrl) && !urlsToPreload.includes(fullUrl)) {
        urlsToPreload.push(fullUrl);
      }
    });

    if (urlsToPreload.length === 0) return;

    // En modo ahorro de datos móvil, precargar solo las 2 escenas siguientes; el resto carga bajo demanda al tocarlas
    const queue = saveData ? urlsToPreload.slice(0, 2) : urlsToPreload;

    let cancelled = false;
    let idx = 0;
    let timerId = null;
    let activePreloadImg = null;

    const preloadNext = () => {
      if (cancelled || idx >= queue.length) return;
      const url = queue[idx++];

      if (cachedUrlsRef.current.has(url)) {
        timerId = setTimeout(preloadNext, 80);
        return;
      }

      const bgImg = new Image();
      activePreloadImg = bgImg;
      bgImg.decoding = 'async';
      if ('fetchPriority' in bgImg) {
        bgImg.fetchPriority = 'low';
      }

      const onDone = () => {
        if (cancelled) return;
        markUrlCached(url);
        try {
          useLoader.preload(THREE.TextureLoader, url);
        } catch (e) {
          // Fallback silencioso
        }
        // Pausa breve entre descargas para mantener rotación 3D fluida a 60 FPS
        timerId = setTimeout(preloadNext, 350);
      };

      bgImg.onload = onDone;
      bgImg.onerror = onDone;
      bgImg.src = url;
    };

    // Dar 600ms de prioridad exclusiva a la GPU/escena inicial antes de iniciar la cola secundaria
    timerId = setTimeout(preloadNext, 600);

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
      if (activePreloadImg) {
        activePreloadImg.onload = null;
        activePreloadImg.onerror = null;
      }
    };
  }, [scenes, imageLoaded, activeSceneKey, markUrlCached]);


  // Iniciar con overlay activo para cubrir el frame inicial de carga y orientación de cámara
  const [isTransitioning, setIsTransitioning] = useState(true);
  const [navigatingToScene, setNavigatingToScene] = useState(null);
  const [fadeState, setFadeState] = useState('idle'); // 'idle' | 'fading' | 'clearing' (Disolvencia Cruzada Suave Cinematográfica)
  const [showHelp, setShowHelp] = useState(false);
  const [showDragHint, setShowDragHint] = useState(true);
  const [autoRotateState, setAutoRotateState] = useState(autoRotate);
  const orbitRef = useRef(null);
  const containerRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Control interactivo táctil (activo por defecto en todos los dispositivos)
  const [isInteractive, setIsInteractive] = useState(true);

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      const container = containerRef.current;
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        if (container.requestFullscreen) {
          await container.requestFullscreen();
        } else if (container.webkitRequestFullscreen) {
          await container.webkitRequestFullscreen();
        } else {
          // Fallback por CSS para iOS/iPhone
          setIsFullscreen(true);
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          await document.webkitExitFullscreen();
        } else {
          setIsFullscreen(false);
        }
      }
    } catch (err) {
      console.warn("Fallo en fullscreen nativo, aplicando fallback por CSS:", err);
      setIsFullscreen(!isFullscreen);
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!(document.fullscreenElement || document.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, []);

  const compassRef = useRef(null);

  const orientToNorth = () => {
    if (!orbitRef.current) return;
    const controls = orbitRef.current;
    const camera = controls.object;
    if (camera) {
      setAutoRotateState(false);
      setShowDragHint(false);

      const activeScene = scenes[activeSceneKey] || { heading: { x: 0, y: 0 }, northOffset: 0 };
      const northAngleDeg = activeScene.northOffset || 0;
      
      const azimuth = (northAngleDeg * Math.PI) / 180;
      const polar = controls.getPolarAngle() || Math.PI / 2;

      const radius = 0.1;
      camera.position.x = radius * Math.sin(polar) * Math.sin(azimuth);
      camera.position.y = radius * Math.cos(polar);
      camera.position.z = radius * Math.sin(polar) * Math.cos(azimuth);
      camera.lookAt(0, 0, 0);

      controls.target.set(0, 0, 0);
      controls.update();
    }
  };

  // Cargar escenas dinámicamente de localStorage o fallback a tourData

  // Cargar escenas dinámicamente cuando cambia el tourId
  useEffect(() => {
    const fetchTourData = async () => {
      // Activar overlay durante la carga para evitar que hotspots aparezcan sin orientar
      setIsTransitioning(true);

      const finishLoad = (parsed, firstScene) => {
        // 1. Cargar las escenas locales de inmediato para iniciar la descarga de texturas e interactividad sin demoras
        setScenes(parsed);
        setActiveSceneKey(firstScene);
        // Breve espera para que HeadingController oriente la cámara sin saltos
        setTimeout(() => setIsTransitioning(false), 120);

        // 2. Solo sincronizar con Google Sheets si esta propiedad explícitamente lo solicita (conectarSheets === true)
        if (conectarSheets) {
          fetchLotesFromSheets().then((sheetsLotes) => {
            if (sheetsLotes && sheetsLotes.length > 0) {
              const lowerTourId = tourId.toLowerCase();
              const targetProject = lowerTourId === 'inmobiliaria7'
                ? 'sanluis'
                : (lowerTourId.startsWith('inmobiliaria') ? 'inmobiliaria' : lowerTourId);
              const projectLotes = sheetsLotes.filter(l => 
                l.proyecto && l.proyecto.toString().trim().toLowerCase() === targetProject
              );

              if (projectLotes.length > 0) {
                setScenes((prevScenes) => {
                  const updatedScenes = JSON.parse(JSON.stringify(prevScenes));
                  Object.keys(updatedScenes).forEach(sceneKey => {
                    const scene = updatedScenes[sceneKey];
                    if (scene.hotspots && Array.isArray(scene.hotspots)) {
                      scene.hotspots = scene.hotspots.map(hs => {
                        if ((hs.tipo === 'lote' || hs.tipo === 'poligono') && hs.manzana && hs.lote) {
                          const match = projectLotes.find(l => 
                            l.manzana && l.manzana.toString().trim().toUpperCase() === hs.manzana.toString().trim().toUpperCase() &&
                            l.lote && l.lote.toString().trim() === hs.lote.toString().trim()
                          );

                          if (match) {
                            return {
                              ...hs,
                              estado: match.estado || hs.estado,
                              precio: match.precio || hs.precio,
                              area: match.area || hs.area,
                              color: getColorForEstado(match.estado)
                            };
                          }
                        }
                        return hs;
                      });
                    }
                  });
                  return updatedScenes;
                });
              }
            }
          }).catch((error) => {
            console.error("Error al sincronizar con Google Sheets en el visor:", error);
          });
        }
      };

      // 1. LocalStorage (solo en entorno local de desarrollo para el editor interno 360°)
      if (import.meta.env.DEV) {
        const localSaved = localStorage.getItem(`nexus_tour_data_${tourId}`);
        if (localSaved && localSaved !== 'undefined') {
          try {
            const cleanedSaved = localSaved
              .replace(/\/descargas_kuula\//g, '/tour/')
              .replace(/\.(jpg|jpeg|png)(["'?])/gi, '.webp$2');
            const parsed = JSON.parse(cleanedSaved);

            let isConsistent = true;
            if (tourId === 'inmobiliaria') {
              const hasCasaImages = Object.values(parsed).some(scene =>
                scene.imagen && scene.imagen.includes('casasalidapuno')
              );
              if (hasCasaImages) isConsistent = false;
            }
            if (tourId === 'altorinconada') {
              const hasTaparachiImages = Object.values(parsed).some(scene =>
                scene.imagen && scene.imagen.includes('taparachi-810')
              );
              if (hasTaparachiImages) isConsistent = false;
            }
            const hasDeletedPaths = Object.values(parsed).some(scene =>
              scene.imagen && (scene.imagen.includes('terreno_shuancane') || scene.imagen.includes('colegio_SC') || scene.imagen.includes('RodolfoDiesel'))
            );
            if (hasDeletedPaths) isConsistent = false;

            if (!isConsistent) {
              localStorage.removeItem(`nexus_tour_data_${tourId}`);
            } else {
              const firstScene = Object.keys(parsed)[0];
              if (firstScene) {
                if (cleanedSaved !== localSaved) {
                  localStorage.setItem(`nexus_tour_data_${tourId}`, cleanedSaved);
                }
                finishLoad(parsed, firstScene);
                return;
              }
            }
          } catch (e) {
            console.error(e);
          }
        }
      }

      // 2. Chunk JSON dividido por propiedad (carga bajo demanda con caché instantánea en memoria)
      if (LOADED_TOURS_CACHE[tourId]) {
        const cachedTour = LOADED_TOURS_CACHE[tourId];
        const firstScene = Object.keys(cachedTour)[0];
        if (firstScene) {
          finishLoad(cachedTour, firstScene);
          return;
        }
      }

      if (TOUR_LOADERS[tourId]) {
        try {
          const mod = await TOUR_LOADERS[tourId]();
          const bundled = mod?.default || mod;
          if (bundled && Object.keys(bundled).length > 0) {
            LOADED_TOURS_CACHE[tourId] = bundled;
            const firstScene = Object.keys(bundled)[0];
            finishLoad(bundled, firstScene);
            return;
          }
        } catch (e) {
          console.warn(`Fallo al cargar chunk de tourId: ${tourId}`, e);
        }
      }

      // 3. Archivo físico (por si es un tour nuevo no empaquetado)
      try {
        const res = await fetch(`${import.meta.env.BASE_URL.replace(/\/$/, "")}/tours/${tourId}.json`);
        if (res.ok) {
          const parsed = await res.json();
          const firstScene = Object.keys(parsed)[0];
          if (firstScene) {
            finishLoad(parsed, firstScene);
            return;
          }
        }
      } catch (e) {
        console.warn(`No se pudo cargar el archivo físico para tourId: ${tourId}`);
      }

      // 4. Fallback
      finishLoad(tourData, 'sala');
    };

    fetchTourData();
  }, [tourId]);

  // Mantener actualizado el visor con los cambios del editor local (en localStorage)
  useEffect(() => {
    const handleStorageChange = (e) => {
      if (e && e.key !== null && e.key !== `nexus_tour_data_${tourId}`) return;
      const saved = localStorage.getItem(`nexus_tour_data_${tourId}`);
      if (saved && saved !== 'undefined') {
        try {
          const parsed = JSON.parse(saved);
          setScenes(parsed);
        } catch (err) {
          console.error(err);
        }
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [tourId]);



  const isDev = import.meta.env.DEV && import.meta.env.VITE_ENABLE_360_EDITOR === 'true';

  const [filtro, setFiltro] = useState(activeScene.filtro || 'normal');

  useEffect(() => {
    if (activeScene && activeScene.filtro) {
      setFiltro(activeScene.filtro);
    } else {
      setFiltro('normal');
    }
  }, [activeSceneKey, scenes, activeScene]);

  // Lógica de navegación: Opción 2 - Disolvencia Cruzada Suave (Estilo Cinematográfico / Soft Fade)
  const handleNavigate = (targetDestiny) => {
    if (fadeState !== 'idle' || !targetDestiny || targetDestiny === activeSceneKey) return;
    const targetScene = scenes[targetDestiny];
    if (!targetScene) return;

    const fullUrl = targetScene.imagen?.startsWith('http') || targetScene.imagen?.startsWith('data:')
      ? targetScene.imagen
      : `${import.meta.env.BASE_URL.replace(/\/$/, "")}${targetScene.imagen}`;

    // Ejecuta la disolvencia suave y sedosa sin cortes secos ni pantallazos oscuros
    const executeSoftFade = () => {
      setNavigatingToScene(null);

      // 1. Fase de Suavizado: La imagen actual se difumina con un blur suave y transparente (280ms)
      setFadeState('fading');

      // 2. En el punto de máxima suavidad, cambiamos la escena y heading
      setTimeout(() => {
        setActiveSceneKey(targetDestiny);
        setFadeState('clearing');

        // 3. Fase de Enfoque: La nueva escena emerge cristalina y nítida (320ms)
        setTimeout(() => {
          setFadeState('idle');
        }, 320);
      }, 280);
    };

    // Verificar si la imagen ya está en memoria caché del navegador
    if (cachedUrlsRef.current.has(fullUrl)) {
      executeSoftFade();
      return;
    }

    const checkImg = new Image();
    checkImg.decoding = 'async';
    if ('fetchPriority' in checkImg) {
      checkImg.fetchPriority = 'high';
    }
    checkImg.src = fullUrl;

    if (checkImg.complete) {
      markUrlCached(fullUrl);
      executeSoftFade();
    } else {
      // Si la red aún está descargando, MANTENEMOS la escena actual visible sin oscurecer
      setNavigatingToScene(targetDestiny);
      checkImg.onload = () => {
        markUrlCached(fullUrl);
        executeSoftFade();
      };
      checkImg.onerror = () => executeSoftFade(); // Fallback de seguridad
    }
  };


  // Deshabilitar scroll en el body y ocultar el navbar cuando el visor está expandido
  useEffect(() => {
    const navbar = document.querySelector('nav');
    if (isExpanded) {
      document.body.style.overflow = 'hidden';
      if (navbar) {
        navbar.style.transform = 'translateY(-100%)';
        navbar.style.opacity = '0';
        navbar.style.pointerEvents = 'none';
      }
    } else {
      document.body.style.overflow = '';
      if (navbar) {
        navbar.style.transform = 'translateY(0)';
        navbar.style.opacity = '1';
        navbar.style.pointerEvents = 'auto';
      }
    }
    return () => {
      document.body.style.overflow = '';
      if (navbar) {
        navbar.style.transform = '';
        navbar.style.opacity = '';
        navbar.style.pointerEvents = '';
      }
    };
  }, [isExpanded]);

  // Manejar el cierre del modo expandido presionando la tecla Escape (Esc)
  useEffect(() => {
    if (!isExpanded) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        setIsExpanded(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isExpanded, setIsExpanded]);

  // Ocultar la pista de arrastrar inicial automáticamente después de 4 segundos
  useEffect(() => {
    const timer = setTimeout(() => {
      setShowDragHint(false);
    }, 4000);
    return () => clearTimeout(timer);
  }, [activeSceneKey]);

  // Controles de cámara táctiles / en pantalla
  const handleRotate = (dir) => {
    if (!orbitRef.current) return;
    const controls = orbitRef.current;
    const camera = controls.object;
    if (camera) {
      const step = 0.15; // Radianes
      const polarStep = 0.08;

      let azimuth = controls.getAzimuthalAngle() || 0;
      let polar = controls.getPolarAngle() || Math.PI / 2;

      if (dir === 'left') azimuth += step;
      if (dir === 'right') azimuth -= step;
      if (dir === 'up') polar = Math.max(0.2, polar - polarStep);
      if (dir === 'down') polar = Math.min(Math.PI - 0.2, polar + polarStep);

      const r = 0.1;
      camera.position.x = r * Math.sin(polar) * Math.sin(azimuth);
      camera.position.y = r * Math.cos(polar);
      camera.position.z = r * Math.sin(polar) * Math.cos(azimuth);
      camera.lookAt(0, 0, 0);
      controls.update();
    }
  };

  const handleZoom = (type) => {
    if (!orbitRef.current) return;
    const camera = orbitRef.current.object;
    if (camera) {
      let fov = camera.fov;
      if (type === 'in') {
        fov = Math.max(35, fov - 8);
      } else {
        fov = Math.min(85, fov + 8);
      }
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  };

  const tourContent = (
    <div
      ref={containerRef}
      className={
        isFullscreen
          ? "fixed inset-0 w-screen h-screen z-[99999] bg-[#020617] flex flex-col overflow-hidden"
          : isExpanded
          ? "fixed inset-4 md:inset-10 z-[99999] bg-[#020617]/95 backdrop-blur-xl border border-white/15 shadow-[0_0_50px_rgba(0,0,0,0.85)] transition-all duration-300 rounded-3xl overflow-hidden flex flex-col"
          : "w-full h-full relative group/tour transition-all duration-500 overflow-hidden rounded-3xl flex flex-col"
      }
    >
      <ViewerErrorBoundary resetKey={`${tourId}-${activeSceneKey}-${displayImage}`}>
      <Canvas
        camera={{ position: [0, 0, 0.1] }}
        dpr={[1, 1.25]}
        onCreated={bindZoomSafePointerEvents}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.05
        }}
        className={`w-full h-[calc(100%-50px)] md:h-full cursor-grab active:cursor-grabbing transition-[opacity,filter] ${
          fadeState === 'fading'
            ? 'blur-[5px] opacity-75 duration-280 ease-in-out pointer-events-none'
            : fadeState === 'clearing'
            ? 'blur-0 opacity-100 duration-320 ease-out'
            : 'blur-0 opacity-100 duration-200'
        }`}
        style={{ filter: getFilterCss(activeScene?.filtro || filtro, activeScene?.colorSettings) }}
        onPointerDown={() => {
          if (autoRotateState) setAutoRotateState(false);
          if (showDragHint) setShowDragHint(false);
        }}
      >
        <Suspense fallback={<LoaderFallback />}>
          {displayImage && <PanoramaSphere imagePath={displayImage} onReady={handleSphereReady} />}

          {activeScene.hotspots?.map((hs, index) => {
            if (hs.tipo === 'poligono' || hs.tipo === 'linea') {
              return (
                <Polygon3D
                  key={`${activeSceneKey}-poly-${index}`}
                  vertices={hs.vertices}
                  color={hs.color}
                  opacidad={hs.opacidad}
                  colorBorde={hs.colorBorde}
                  grosorBorde={hs.grosorBorde}
                  mostrarRelleno={hs.mostrarRelleno}
                  mostrarBorde={hs.mostrarBorde}
                  mostrarEtiqueta={hs.mostrarEtiqueta}
                  texto={hs.texto}
                  manzana={hs.manzana}
                  lote={hs.lote}
                  estado={hs.estado}
                  precio={hs.precio}
                  area={hs.area}
                  fontSize={hs.fontSize}
                  colorTexto={hs.colorTexto}
                  colorFondo={hs.colorFondo}
                  fondoTransparente={hs.fondoTransparente}
                  fuente={hs.fuente}
                  mostrarTextoSiempre={hs.mostrarTextoSiempre}
                  negrita={hs.negrita}
                  cursiva={hs.cursiva}
                  posicionTipo={hs.posicionTipo}
                  escalaZoom={hs.escalaZoom}
                  escala={hs.escala}
                  sombra={hs.sombra}
                  rotacion={hs.rotacion}
                  inclinacion={hs.inclinacion}
                  medidasLados={hs.medidasLados}
                  medidasEstilo={hs.medidasEstilo}
                  isEditMode={false}
                  isLinea={hs.tipo === 'linea'}
                />
              );
            }

            return (
              <Hotspot
                key={`${activeSceneKey}-hs-${index}`}
                posicion={hs.posicion}
                destino={hs.destino}
                texto={hs.texto}
                escala={hs.escala}
                inclinacion={hs.inclinacion}
                rotacion={hs.rotacion}
                tipo={hs.tipo}
                color={hs.color}
                icono={hs.icono}
                colorTexto={hs.colorTexto}
                colorFondo={hs.colorFondo}
                url={hs.url}
                ancho={hs.ancho}
                alto={hs.alto}
                opacidad={hs.opacidad}
                posicionTipo={hs.posicionTipo}
                escalaZoom={hs.escalaZoom}
                sombra={hs.sombra}
                fondoTransparente={hs.fondoTransparente}
                negrita={hs.negrita}
                cursiva={hs.cursiva}
                mostrarTextoSiempre={hs.mostrarTextoSiempre}
                fontSize={hs.fontSize}
                nombreDestino={scenes[hs.destino]?.nombre}
                fuente={hs.fuente}
                onNavigate={handleNavigate}
                manzana={hs.manzana}
                lote={hs.lote}
                estado={hs.estado}
                precio={hs.precio}
                area={hs.area}
                volumen3D={hs.volumen3D}
                direccion3D={hs.direccion3D}
                colorCanto={hs.colorCanto}
                strokeGrosor={hs.strokeGrosor}
                colorStroke={hs.colorStroke}
              />
            );
          })}
        </Suspense>

        <OrbitControls
          ref={orbitRef}
          enableZoom={false}
          enablePan={false}
          rotateSpeed={-0.30}
          enableDamping={true}
          dampingFactor={0.12}
          autoRotate={autoRotateState}
          autoRotateSpeed={-0.3}
          enabled={isInteractive}
        />
        <FovZoomController />
        <HeadingController heading={activeScene.heading} activeSceneKey={activeSceneKey} controlsRef={orbitRef} />
        <CompassController controlsRef={orbitRef} compassRef={compassRef} northOffset={activeScene.northOffset || 0} />
      </Canvas>
      </ViewerErrorBoundary>

      {/* Velo Cinematográfico Suave de Disolvencia Cruzada (Sin pantallazo negro ni cortes) */}
      <div
        className={`absolute inset-0 pointer-events-none z-30 transition-opacity duration-300 ${
          fadeState === 'fading' ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background: 'rgba(15, 23, 42, 0.18)',
          backdropFilter: fadeState === 'fading' ? 'blur(2px)' : 'none',
          display: fadeState !== 'idle' ? 'block' : 'none'
        }}
      />

      {/* Capa de Fundido inicial para primer arranque */}
      {isTransitioning && fadeState === 'idle' && (
        <div className="absolute inset-0 bg-slate-950/80 transition-opacity duration-150 pointer-events-none z-30 opacity-100" />
      )}

      {/* Indicador Flotante Sutil mientras se Descarga la Siguiente Escena (La vista actual NO se oscurece) */}
      {navigatingToScene && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 bg-slate-950/85 border border-cyan-400/40 text-cyan-200 text-[11px] md:text-xs font-bold px-4 py-2 rounded-full backdrop-blur-md shadow-2xl flex items-center gap-2.5 pointer-events-none animate-fade-in">
          <div className="w-3.5 h-3.5 border-2 border-cyan-400/30 border-t-cyan-400 rounded-full animate-spin"></div>
          <span>Cargando {scenes[navigatingToScene]?.nombre || 'vista'}...</span>
        </div>
      )}

      {/* Panel Superior de Control de Escena */}
      <div className="absolute top-3 left-3 right-3 md:top-6 md:left-6 md:right-6 flex items-start justify-between pointer-events-none z-20">
        {/* Panel Unificado: Nombre del Entorno y Descripción */}
        <div className="glass-panel border-white/10 backdrop-blur-md p-2 px-3 md:p-4 rounded-xl md:rounded-2xl pointer-events-auto max-w-[150px] md:max-w-sm animate-fade-in shadow-lg">
          <div className="flex items-center gap-1.5 md:gap-2">
            <Compass className="w-3.5 h-3.5 text-cyan-400 animate-pulse flex-shrink-0" />
            <h3 className="text-white font-bold text-[10px] md:text-sm tracking-tight truncate">{activeScene.nombre}</h3>
          </div>
          {activeScene.descripcion && (
            <p className="hidden md:block text-gray-400 text-xs leading-relaxed mt-1">
              {activeScene.descripcion}
            </p>
          )}
        </div>

        {/* Botones de Control del Sistema */}
        <div className="flex items-center gap-2 pointer-events-auto">




          {/* Botón de Editor Privado (Solo desarrollo) */}
          {isDev && (
            <button
              onClick={() => window.open(`${import.meta.env.BASE_URL}editor-360-privado/${tourId}`, '_blank')}
              className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 hover:text-white hover:bg-cyan-500/20 transition-all cursor-pointer shadow-lg"
              title="Abrir Editor Privado"
            >
              <Edit className="w-4.5 h-4.5" />
            </button>
          )}

          {/* Botón de Brújula (Norte Magnético) */}
          <button
            onClick={orientToNorth}
            className="group p-2 md:p-2.5 rounded-xl glass-panel border border-white/10 text-gray-400 hover:text-white hover:bg-white/5 transition-all duration-200 cursor-pointer shadow-lg flex items-center justify-center relative bg-slate-950/40"
            title="Norte Magnético. Clic para orientar al Norte"
          >
            {/* Círculo de la brújula */}
            <div className="w-5 h-5 md:w-6 md:h-6 rounded-full border border-white/25 flex items-center justify-center relative bg-slate-950/40">
              {/* Marca del Norte "N" */}
              <span className="absolute top-[-3.5px] md:top-[-2.5px] text-[6.5px] md:text-[7.5px] font-bold text-red-500 font-mono tracking-tighter">N</span>
              {/* Aguja Magnética que rota */}
              <div 
                ref={compassRef} 
                className="w-full h-full flex items-center justify-center"
                style={{ transform: `rotate(${(activeScene.northOffset || 0)}deg)` }}
              >
                {/* Aguja de la brújula (SVG Premium) */}
                <svg width="6" height="14" md:width="8" md:height="18" viewBox="0 0 8 18" fill="none" className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]">
                  {/* Punta roja (Norte) */}
                  <path d="M4 1L7 9H1L4 1Z" fill="#ef4444" />
                  {/* Punta plateada (Sur) */}
                  <path d="M4 17L1 9H7L4 17Z" fill="#cbd5e1" />
                </svg>
              </div>
            </div>
          </button>

          <button
            onClick={() => setShowHelp(!showHelp)}
            className={`p-2.5 md:p-3 rounded-xl border transition-all duration-200 cursor-pointer ${showHelp
                ? 'bg-cyan-500/25 border-cyan-400/40 text-cyan-300'
                : 'glass-panel border-white/10 text-gray-400 hover:text-white hover:bg-white/5'
              }`}
            title="Mostrar Guía de Navegación"
          >
            <HelpCircle className="w-4 h-4 md:w-4.5 md:h-4.5" />
          </button>
        </div>
      </div>





      {/* Overlay de Guía de Navegación (Flotante y limpio) */}
      {showHelp && (
        <div className="absolute top-24 right-6 max-w-xs glass-panel border-cyan-400/20 backdrop-blur-md p-4 rounded-2xl pointer-events-auto animate-fade-in shadow-xl z-20">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400 mt-0.5">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h5 className="text-white font-bold text-xs uppercase tracking-wide mb-1">Guía del Recorrido</h5>
              <ul className="text-gray-400 text-[10px] leading-relaxed space-y-1.5 list-disc list-inside">
                <li><strong className="text-gray-200">Rotar:</strong> Clic izquierdo y arrastra.</li>
                <li><strong className="text-gray-200">Zoom:</strong> Rueda del ratón.</li>
                <li><strong className="text-gray-200">Navegar:</strong> Clic en los puntos de escena.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Selector de Miniaturas Flotante (Muy limpio en el pie central del visor) */}
      {showThumbnails && (
        <div className="w-full h-[50px] md:absolute md:bottom-6 md:left-1/2 md:right-auto md:-translate-x-1/2 z-20 bg-[#070a13]/70 md:bg-slate-950/70 border-t md:border border-white/5 md:border-white/10 md:rounded-2xl backdrop-blur-md shadow-2xl pointer-events-auto md:max-w-[90%] flex items-center relative flex-shrink-0 overflow-hidden">
          
          {/* Indicador Izquierdo (Chevron con fade) - Solo Móviles */}
          <button
            onClick={() => {
              const el = document.getElementById('scenes-scroll-container');
              if (el) el.scrollBy({ left: -140, behavior: 'smooth' });
            }}
            className="md:hidden flex items-center justify-center w-8 h-full text-gray-500 hover:text-white bg-gradient-to-r from-[#070a13] to-transparent z-30 cursor-pointer active:scale-75 transition-all flex-shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          {/* Carrusel Deslizable */}
          <div 
            id="scenes-scroll-container"
            className="flex-grow h-full flex gap-2.5 overflow-x-auto scrollbar-none items-center px-2 md:px-2 py-2"
          >
            {Object.keys(scenes).map((sceneKey) => {
              const thumbUrl = resolveAssetUrl(scenes[sceneKey]?.imagen);
              const isThumbCached = thumbUrl && cachedUrls.has(thumbUrl);
              return (
              <button
                key={`thumb-${sceneKey}`}
                onClick={() => handleNavigate(sceneKey)}
                className={`flex items-center gap-1.5 md:gap-2 px-2.5 py-1.5 rounded-lg md:rounded-xl transition-all duration-300 border cursor-pointer whitespace-nowrap ${activeSceneKey === sceneKey
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300 font-bold scale-102 shadow-[0_0_12px_rgba(6,182,212,0.25)]'
                    : navigatingToScene === sceneKey
                    ? 'bg-cyan-950/60 border-cyan-400/60 text-cyan-200 animate-pulse shadow-[0_0_10px_rgba(6,182,212,0.2)]'
                    : 'bg-white/5 border-white/5 text-gray-400 hover:text-white hover:bg-white/10'
                  }`}
              >
                <div className="w-5 h-5 md:w-6 md:h-6 rounded-md overflow-hidden border border-white/10 flex-shrink-0 flex items-center justify-center bg-slate-900/90">
                  {isThumbCached ? (
                    <img
                      src={thumbUrl}
                      alt={scenes[sceneKey].nombre}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover pointer-events-none"
                    />
                  ) : (
                    <Camera className="w-3 h-3 text-cyan-400/75 pointer-events-none" />
                  )}
                </div>

                <span className="text-[9px] md:text-[10px] uppercase tracking-wider font-semibold">{scenes[sceneKey].nombre}</span>
              </button>
              );
            })}
          </div>

          {/* Indicador Derecho (Chevron con fade) - Solo Móviles */}
          <button
            onClick={() => {
              const el = document.getElementById('scenes-scroll-container');
              if (el) el.scrollBy({ left: 140, behavior: 'smooth' });
            }}
            className="md:hidden flex items-center justify-center w-8 h-full text-gray-500 hover:text-white bg-gradient-to-l from-[#070a13] to-transparent z-30 cursor-pointer active:scale-75 transition-all flex-shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Indicador de Carga HTML Inteligente con Fondo Visual Inmediato */}
      {(!imageLoaded || activeSceneKey === '__loading__') && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#070a13] z-40 overflow-hidden">
          {placeholderImage && (
            <img 
              src={placeholderImage.startsWith('http') || placeholderImage.startsWith('data:') ? placeholderImage : `${import.meta.env.BASE_URL.replace(/\/$/, "")}${placeholderImage}`} 
              alt="Cargando entorno" 
              className="absolute inset-0 w-full h-full object-cover opacity-25 filter blur-md scale-105 pointer-events-none" 
            />
          )}
          <div className="relative z-10 flex flex-col items-center justify-center bg-slate-950/80 border border-cyan-500/20 backdrop-blur-xl px-8 py-6 rounded-3xl text-center shadow-2xl min-w-[260px] animate-fade-in">
            <div className="relative flex items-center justify-center w-16 h-16 mb-4">
              <div className="absolute w-full h-full border-4 border-cyan-500/20 rounded-full"></div>
              <div className="absolute w-full h-full border-4 border-t-cyan-400 rounded-full animate-spin"></div>
              <Compass className="w-6 h-6 text-cyan-400 animate-pulse" />
            </div>
            <h4 className="text-white font-bold text-sm tracking-wide uppercase font-display">Cargando Entorno 3D</h4>
            <p className="text-gray-400 text-xs mt-1">Iniciando escena interactiva...</p>
          </div>
        </div>
      )}

      {/* Botón de Fullscreen nativo / simulado por CSS (Esquina inferior derecha) */}
      <div className="absolute right-3 bottom-[60px] md:right-6 md:bottom-6 z-20 flex flex-col gap-2 pointer-events-auto">
        <button
          onClick={toggleFullscreen}
          className="p-2 md:p-3 rounded-xl glass-panel border border-white/15 backdrop-blur-md text-cyan-400 hover:text-white hover:scale-105 active:scale-95 transition-all shadow-2xl cursor-pointer flex items-center justify-center bg-[#0f172a]/80"
          title={isFullscreen ? "Salir de pantalla completa" : "Pantalla Completa (Fullscreen)"}
        >
          {isFullscreen ? (
            <Minimize2 className="w-4 h-4 md:w-4.5 md:h-4.5" />
          ) : (
            <Maximize2 className="w-4 h-4 md:w-4.5 md:h-4.5" />
          )}
        </button>
      </div>

    </div>
  );

  return (
    <>
      {isExpanded && (
        <div
          className="fixed inset-0 bg-[#020617]/85 backdrop-blur-sm z-[99998] transition-opacity duration-300 pointer-events-auto"
          onClick={() => setIsExpanded(false)}
        />
      )}
      {tourContent}
    </>
  );
}
