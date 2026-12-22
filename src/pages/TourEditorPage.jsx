import React, { useState, useEffect, useRef, Suspense } from 'react';
import { Canvas, useLoader, useThree, useFrame } from '@react-three/fiber';
import { OrbitControls, Html } from '@react-three/drei';
import * as THREE from 'three';
import { 
  Compass, 
  Trash2, 
  Lock, 
  Unlock, 
  Plus, 
  Save, 
  Sparkles, 
  ChevronRight,
  ChevronDown,
  Upload,
  Layers,
  Settings,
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
  Type,
  Image as ImageIcon,
  ShoppingCart,
  Home,
  Link,
  Map,
  Eye,
  Folder,
  FolderPlus,
  Check,
  X,
  Square,
  Minus,
  Spline,
  PenTool,
  Maximize2,
  Ruler,
  RotateCw
} from 'lucide-react';
import Polygon3D from '../components/Polygon3D';
import { tourData as initialTourData } from '../data/tourData';
import { fetchLotesFromSheets, getColorForEstado } from '../services/googleSheets';
import { bindZoomSafePointerEvents } from '../utils/canvasEvents';
import { useParams } from 'react-router-dom';

// Función para redimensionar y comprimir imágenes 360° en el cliente (WebP alta fidelidad)
const optimizePanoramaImage = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        // Limitar ancho máximo a 4096px (estándar WebGL óptimo para móviles y TVs)
        const maxWidth = 4096;
        if (width > maxWidth) {
          width = maxWidth;
          height = Math.round(width / 2); // mantener relación de aspecto 2:1 equirrectangular
        }

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        // Exportar a WebP con calidad 0.82 (balance óptimo de nitidez 4K y alto rendimiento de carga)
        const compressedBase64 = canvas.toDataURL('image/webp', 0.82);
        resolve(compressedBase64);
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

// Función para redimensionar y comprimir imágenes normales (tarjetas de imagen en 3D) en WebP
const optimizeNormalImage = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        // Limitar ancho máximo a 1200px para tarjetas planas incrustadas
        const maxWidth = 1200;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        // Exportar a WebP con calidad 0.82
        const compressedBase64 = canvas.toDataURL('image/webp', 0.82);
        resolve(compressedBase64);
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};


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

// Componente de Zoom por FOV
function FovZoomController({ zoomFov, setZoomFov }) {
  const { camera, gl } = useThree();
  const targetFov = useRef(zoomFov);

  // Sincronizar el FOV objetivo cuando cambie el slider
  useEffect(() => {
    targetFov.current = zoomFov;
  }, [zoomFov]);

  useEffect(() => {
    const canvas = gl.domElement;
    const handleWheel = (e) => {
      e.preventDefault();
      // Sensibilidad un poco más baja para control de zoom fino
      let newFov = targetFov.current + e.deltaY * 0.035;
      // Límites más naturales (15° zoom muy de cerca, 120° gran angular extremo)
      newFov = Math.max(15, Math.min(120, newFov));
      targetFov.current = newFov;
      if (setZoomFov) {
        setZoomFov(Math.round(newFov));
      }
    };
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [gl, setZoomFov]);

  useFrame(() => {
    // Interpolar suavemente hacia el FOV objetivo (lerp)
    if (Math.abs(camera.fov - targetFov.current) > 0.01) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov.current, 0.15);
      camera.updateProjectionMatrix();
    }
  });

  return null;
}

// Error Boundary para capturar excepciones de texturas o renderizado 3D y evitar pantallas negras
class CanvasErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.warn("Advertencia en motor 3D (textura o escena):", error);
  }
  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, error: null });
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-slate-950/95 text-center p-6 select-none">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mb-4">
            <Compass className="w-8 h-8 animate-pulse" />
          </div>
          <h3 className="text-white font-bold text-base mb-2">No se pudo cargar la imagen panorámica</h3>
          <p className="text-gray-400 text-xs max-w-md mb-5 leading-relaxed">
            La imagen asociada a esta escena no fue encontrada o fue removida del disco. Puedes cambiar a otra escena en la galería inferior o agregar imágenes con el botón <strong>+ AGREGAR IMAGEN 360</strong>.
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, error: null })}
            className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-lg"
          >
            Reintentar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// Esfera 3D
function PanoramaSphere({ imagePath }) {
  const texture = useLoader(THREE.TextureLoader, imagePath);
  
  // Configurar filtros de textura para alta resolución y fluidez sin difuminado
  useEffect(() => {
    if (texture) {
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      texture.colorSpace = THREE.SRGBColorSpace; // Calibración de color sRGB nativo
      texture.needsUpdate = true;
    }
  }, [texture]);

  return (
    <mesh scale={[-1, 1, 1]}>
      <sphereGeometry args={[500, 60, 40]} />
      <meshBasicMaterial map={texture} side={THREE.BackSide} />
    </mesh>
  );
}

// Fallback de carga
function LoaderFallback() {
  return (
    <Html center>
      <div className="flex flex-col items-center justify-center bg-slate-950/90 border border-amber-500/20 backdrop-blur-lg px-8 py-6 rounded-3xl text-center shadow-2xl min-w-[260px]">
        <div className="relative flex items-center justify-center w-16 h-16 mb-4">
          <div className="absolute w-full h-full border-4 border-amber-500/20 rounded-full animate-pulse"></div>
          <div className="absolute w-full h-full border-4 border-t-amber-400 rounded-full animate-spin"></div>
          <Compass className="w-6 h-6 text-amber-400" />
        </div>
        <h4 className="text-white font-bold text-sm tracking-wide uppercase">Cargando Panorama 3D</h4>
      </div>
    </Html>
  );
}


// Componente de R3F para orientar la cámara al heading de la escena activa usando el ciclo useFrame para evitar race conditions
function HeadingController({ heading, activeSceneKey, controlsRef }) {
  const { camera } = useThree();
  const hasOriented = useRef(false);

  useEffect(() => {
    hasOriented.current = false;
  }, [activeSceneKey, heading]);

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

// Componente de R3F para actualizar la rotación física del Norte Magnético en tiempo real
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

    // 2. Control de escala (escalaZoom === false mantiene tamaño constante frente al zoom)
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
    <group ref={groupRef} position={posicion}>
      {children}
    </group>
  );
}

// Asigna la referencia de la cámara activa de Three.js al componente padre
function CameraRefAssigner({ cameraRef }) {
  const { camera } = useThree();
  
  useEffect(() => {
    if (cameraRef) {
      cameraRef.current = camera;
    }
  }, [camera, cameraRef]);

  return null;
}

// Componente memorizado para cada tarjeta de imagen individual para evitar re-renderizados innecesarios
const ProjectImageItem = React.memo(function ProjectImageItem({ 
  img, 
  isSelected, 
  imageSelectorMode, 
  onClick,
  onDelete
}) {
  const handleClick = () => {
    onClick(img);
  };

  const handleDelete = (e) => {
    e.stopPropagation();
    if (onDelete) {
      onDelete(img);
    }
  };

  return (
    <div
      onClick={handleClick}
      className={`bg-slate-950 border rounded-2xl overflow-hidden cursor-pointer transition-all hover:-translate-y-1 hover:shadow-lg flex flex-col group select-none relative ${
        isSelected ? 'border-amber-500 ring-2 ring-amber-500/30' : 'border-white/5 hover:border-amber-400/40'
      }`}
    >
      {/* Botón Eliminar Imagen (Basurero) */}
      {onDelete && (
        <button
          onClick={handleDelete}
          className="absolute top-2.5 left-2.5 z-20 w-6 h-6 rounded-lg bg-red-650 hover:bg-red-650 text-white flex items-center justify-center border border-red-500 transition-all opacity-0 group-hover:opacity-100 hover:scale-105 active:scale-95 shadow-md shadow-red-950/20"
          title="Eliminar esta imagen del servidor permanentemente"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}

      {/* Indicador visual de selección en modo Tour */}
      {imageSelectorMode === 'tour' && (
        <div className={`absolute top-2.5 right-2.5 z-10 w-5 h-5 rounded-full flex items-center justify-center border transition-all ${
          isSelected 
            ? 'bg-amber-500 border-amber-400 text-slate-950 font-bold text-[10px]' 
            : 'bg-black/40 border-white/30 text-transparent'
        }`}>
          {isSelected ? '✓' : ''}
        </div>
      )}

      <div className="aspect-video w-full bg-slate-900 border-b border-white/5 overflow-hidden flex items-center justify-center relative">
        <img 
          src={img.url ? (img.url.startsWith('http') || img.url.startsWith('data:') ? img.url : `${import.meta.env.BASE_URL.replace(/\/$/, "")}${img.url}`) : ''} 
          alt={img.name} 
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          loading="lazy"
        />
        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
          <span className="text-[10px] bg-amber-500 text-slate-950 font-bold py-1 px-2.5 rounded-full uppercase tracking-wider shadow">
            {imageSelectorMode === 'tour' ? (isSelected ? 'Quitar' : 'Marcar') : 'Seleccionar'}
          </span>
        </div>
      </div>
      <div className="p-2.5 flex flex-col justify-between flex-1">
        <span className="text-[10px] font-bold text-white group-hover:text-amber-400 transition-colors line-clamp-1 break-all" title={img.name}>
          {img.name}
        </span>
        <span className="text-[8px] font-semibold text-gray-500 uppercase tracking-wider mt-1 block">
          {img.category}
        </span>
      </div>
    </div>
  );
});

// Componente Modal interactivo para seleccionar imágenes ya cargadas en el servidor del proyecto
function ProjectImageSelectorModal({ isOpen, onClose, onSelect, tourId, imageSelectorMode }) {
  const [images, setImages] = useState([]);
  const [folders, setFolders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeCategory, setActiveCategory] = useState('Imágenes Generales');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedItems, setSelectedItems] = useState([]);
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  // Limpiar seleccionados al abrir la modal
  useEffect(() => {
    if (isOpen) {
      setSelectedItems([]);
      setIsCreatingFolder(false);
      setNewFolderName('');
    }
  }, [isOpen]);

  const fetchImages = async (isFirstLoad = false) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/list-project-images?tourId=${tourId}`);
      if (res.ok) {
        const data = await res.json();
        setImages(data.images || []);
        const fetchedFolders = data.folders || [];
        setFolders(fetchedFolders);
        
        if (isFirstLoad) {
          const availableCategories = ['Imágenes Generales', ...fetchedFolders.map(f => `Tour: ${f}`)];
          const currentTourCategory = availableCategories.find(
            cat => cat.toLowerCase() === `tour: ${tourId.toLowerCase()}`
          );
          if (currentTourCategory) {
            setActiveCategory(currentTourCategory);
          } else if (availableCategories.includes('Imágenes Generales')) {
            setActiveCategory('Imágenes Generales');
          } else if (availableCategories.length > 0) {
            setActiveCategory(availableCategories[0]);
          }
        }
      }
    } catch (err) {
      console.error('Error al listar imágenes del proyecto:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchImages(true);
    }
  }, [isOpen, tourId]);

  const categories = ['Imágenes Generales', ...folders.map(f => `Tour: ${f}`)];

  const filteredImages = React.useMemo(() => {
    return images.filter(img => {
      const matchesCategory = img.category.toLowerCase() === activeCategory.toLowerCase();
      const matchesSearch = img.name.toLowerCase().includes(searchTerm.toLowerCase());
      return matchesCategory && matchesSearch;
    });
  }, [images, activeCategory, searchTerm]);

  const handleItemClick = React.useCallback((img) => {
    if (imageSelectorMode === 'hotspot') {
      onSelect([{ url: img.url, filename: img.name }]);
      onClose();
    } else {
      setSelectedItems(prev => {
        const isAlreadySelected = prev.some(item => item.url === img.url);
        if (isAlreadySelected) {
          return prev.filter(item => item.url !== img.url);
        } else {
          return [...prev, { url: img.url, filename: img.name }];
        }
      });
    }
  }, [imageSelectorMode, onSelect, onClose]);

  const handleConfirmSelection = () => {
    if (selectedItems.length > 0) {
      onSelect(selectedItems);
      onClose();
    }
  };

  // Lógica para seleccionar/desmarcar todo en el filtro activo
  const allFilteredAreSelected = React.useMemo(() => {
    return filteredImages.length > 0 && filteredImages.every(img => 
      selectedItems.some(item => item.url === img.url)
    );
  }, [filteredImages, selectedItems]);

  const handleToggleSelectAll = React.useCallback(() => {
    if (allFilteredAreSelected) {
      const filteredUrls = filteredImages.map(img => img.url);
      setSelectedItems(prev => prev.filter(item => !filteredUrls.includes(item.url)));
    } else {
      setSelectedItems(prev => {
        const newItems = [...prev];
        filteredImages.forEach(img => {
          if (!newItems.some(item => item.url === img.url)) {
            newItems.push({ url: img.url, filename: img.name });
          }
        });
        return newItems;
      });
    }
  }, [allFilteredAreSelected, filteredImages]);

  const handleCreateFolder = async (e) => {
    if (e) e.preventDefault();
    const cleanName = newFolderName.trim();
    if (!cleanName) return;

    try {
      setLoading(true);
      const res = await fetch('/api/create-tour-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderName: cleanName })
      });

      if (res.ok) {
        const data = await res.json();
        await fetchImages(false);
        setActiveCategory(`Tour: ${data.folderName}`);
        setIsCreatingFolder(false);
        setNewFolderName('');
      } else {
        const err = await res.json();
        alert(`Error al crear la carpeta: ${err.error || 'Error desconocido'}`);
      }
    } catch (err) {
      console.error(err);
      alert('Error de conexión al intentar crear la carpeta.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteFolder = async (cat, e) => {
    e.stopPropagation();
    const folderName = cat.replace('Tour: ', '');
    const confirm = window.confirm(
      `¿Estás seguro de que deseas eliminar permanentemente la carpeta "${folderName}" con todas sus imágenes y archivos de configuración asociados?\n\nEsta acción no se puede deshacer.`
    );
    if (!confirm) return;

    try {
      setLoading(true);
      const res = await fetch('/api/delete-tour-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderName })
      });

      if (res.ok) {
        if (activeCategory === cat) {
          setActiveCategory('Imágenes Generales');
        }
        await fetchImages(false);
      } else {
        const err = await res.json();
        alert(`Error al eliminar la carpeta: ${err.error || 'Error desconocido'}`);
      }
    } catch (err) {
      console.error(err);
      alert('Error de conexión al intentar eliminar la carpeta.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteImage = async (img) => {
    const confirm = window.confirm(`¿Estás seguro de que deseas eliminar permanentemente la imagen "${img.name}" de la carpeta del proyecto? Esta acción no se puede deshacer.`);
    if (!confirm) return;

    try {
      const folder = activeCategory.startsWith('Tour: ') 
        ? activeCategory.replace('Tour: ', '') 
        : tourId;

      const res = await fetch('/api/delete-tour-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tourId: folder,
          filename: img.name
        })
      });

      if (res.ok) {
        setSelectedItems(prev => prev.filter(item => item.url !== img.url));
        await fetchImages(false);
      } else {
        const err = await res.json();
        alert(`Error al eliminar la imagen: ${err.error}`);
      }
    } catch (err) {
      console.error(err);
      alert('Error de conexión al intentar eliminar la imagen.');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={onClose}>
      <div 
        className="bg-slate-900 border border-white/10 rounded-3xl w-full max-w-4xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-white font-bold text-sm tracking-wide uppercase">
                {imageSelectorMode === 'tour' ? 'Selección Múltiple de Panorámicas' : 'Galería de Imágenes del Proyecto'}
              </h3>
              <p className="text-[10px] text-gray-500 mt-0.5">
                {imageSelectorMode === 'tour' 
                  ? 'Marca una o varias imágenes para agregarlas todas juntas al recorrido 360' 
                  : 'Selecciona una imagen alojada en las carpetas de tu servidor local'}
              </p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="text-gray-400 hover:text-white bg-white/5 hover:bg-white/10 w-8 h-8 rounded-full transition-all cursor-pointer font-bold text-xs flex items-center justify-center"
          >
            ✕
          </button>
        </div>

        {/* Cuerpo del Explorador de Carpetas de Dos Columnas */}
        <div className="flex-1 flex overflow-hidden min-h-[400px]">
          
          {/* Columna Izquierda: Sidebar de Carpetas */}
          <div className="w-64 border-r border-white/10 bg-slate-950/40 flex flex-col shrink-0 overflow-y-auto p-4 gap-1.5 scrollbar-none select-none">
            <div className="flex items-center justify-between px-2 mb-2">
              <span className="text-[9px] font-black text-gray-500 uppercase tracking-widest block">
                Explorador de Tours
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsCreatingFolder(prev => !prev);
                  setNewFolderName('');
                }}
                className="flex items-center gap-1 text-[10px] font-bold text-amber-400 hover:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 px-2 py-1 rounded-lg transition-all cursor-pointer"
                title="Crear nueva carpeta de propiedad"
              >
                <FolderPlus className="w-3 h-3" />
                <span>Nueva</span>
              </button>
            </div>

            {/* Formulario rápido para crear nueva carpeta */}
            {isCreatingFolder && (
              <form 
                onSubmit={handleCreateFolder}
                className="p-2.5 rounded-xl bg-slate-900 border border-amber-500/30 flex flex-col gap-2 mb-2 animate-fade-in shadow-xl"
              >
                <span className="text-[9px] font-bold text-amber-400 uppercase tracking-wider">Nombre de Carpeta</span>
                <input
                  type="text"
                  placeholder="ej: casa_playa"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  autoFocus
                  className="bg-slate-950 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-amber-400 font-semibold"
                />
                <div className="flex gap-1.5 justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreatingFolder(false);
                      setNewFolderName('');
                    }}
                    className="px-2 py-1 rounded-lg text-[10px] text-gray-400 hover:text-white bg-white/5 hover:bg-white/10 font-bold transition-all cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={!newFolderName.trim()}
                    className="px-2.5 py-1 rounded-lg text-[10px] text-slate-950 bg-amber-500 hover:bg-amber-400 font-bold disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer flex items-center gap-1"
                  >
                    <Check className="w-3 h-3" />
                    <span>Crear</span>
                  </button>
                </div>
              </form>
            )}

            {categories.length === 0 ? (
              <span className="text-xs text-gray-500 italic px-2.5">Sin carpetas</span>
            ) : (
              categories.map((cat) => {
                const isActive = activeCategory === cat;
                const displayName = cat.replace('Tour: ', '');
                const isGeneral = cat === 'Imágenes Generales';

                return (
                  <div
                    key={cat}
                    onClick={() => setActiveCategory(cat)}
                    className={`group w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left text-xs font-bold transition-all duration-200 cursor-pointer ${
                      isActive
                        ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/10'
                        : 'text-gray-400 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 truncate flex-1 min-w-0 pr-1">
                      <Folder className={`w-4 h-4 shrink-0 ${isActive ? 'text-slate-950' : 'text-amber-500'}`} />
                      <span className="truncate">{displayName}</span>
                    </div>

                    {!isGeneral && (
                      <button
                        type="button"
                        onClick={(e) => handleDeleteFolder(cat, e)}
                        title={`Eliminar carpeta "${displayName}"`}
                        className={`p-1 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer shrink-0 ${
                          isActive 
                            ? 'hover:bg-slate-950/20 text-slate-950 hover:text-red-950' 
                            : 'hover:bg-red-500/20 text-gray-400 hover:text-red-400'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Columna Derecha: Panel de Contenido e Imágenes */}
          <div className="flex-grow flex flex-col overflow-hidden bg-slate-900/20">
            
            {/* Cabecera del Panel (Buscador y Selección) */}
            <div className="px-6 py-3 border-b border-white/5 bg-slate-950/30 flex flex-col sm:flex-row gap-3 items-center justify-between shrink-0">
              <div className="text-[10px] text-gray-400 font-bold uppercase tracking-wider select-none">
                Carpeta activa: <span className="text-amber-400 font-extrabold">{activeCategory.replace('Tour: ', '')}</span>
              </div>
              
              <div className="flex gap-2 w-full sm:w-auto items-center shrink-0">
                {imageSelectorMode === 'tour' && filteredImages.length > 0 && (
                  <button
                    onClick={handleToggleSelectAll}
                    className="px-3.5 py-1.5 rounded-xl border border-white/10 hover:border-amber-400/40 text-[10px] font-bold uppercase tracking-wider text-amber-400 hover:text-amber-300 transition-all cursor-pointer bg-slate-950/60 select-none shrink-0"
                  >
                    {allFilteredAreSelected ? 'Desmarcar Todo' : 'Seleccionar Todo'}
                  </button>
                )}
                <input
                  type="text"
                  placeholder="Buscar por nombre..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="bg-slate-950 border border-white/10 rounded-xl px-3 py-1.5 text-xs text-white outline-none focus:border-amber-400 font-medium w-full sm:w-60"
                />
              </div>
            </div>

            {/* Grid de imágenes del Tour seleccionado */}
            <div className="flex-grow overflow-y-auto p-6 scrollbar-thin scrollbar-thumb-white/10 min-h-[300px]">
              {loading ? (
                <div className="w-full h-full flex flex-col items-center justify-center py-20 select-none">
                  <div className="w-10 h-10 border-4 border-amber-500/20 border-t-amber-400 rounded-full animate-spin"></div>
                  <span className="text-xs text-gray-400 mt-3 font-semibold">Cargando archivos locales...</span>
                </div>
              ) : filteredImages.length === 0 ? (
                <div className="w-full h-full flex flex-col items-center justify-center py-20 text-center border border-dashed border-white/5 rounded-2xl select-none">
                  <ImageIcon className="w-12 h-12 text-gray-700 mb-2" />
                  <span className="text-xs text-gray-400 font-bold">Carpeta vacía</span>
                  <p className="text-[10px] text-gray-600 mt-1.5 max-w-xs leading-relaxed">
                    No hay imágenes registradas en esta carpeta. Puedes subir tus fotos 360° utilizando el botón del pie de página.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  {filteredImages.map((img) => {
                    const isSelected = selectedItems.some(item => item.url === img.url);
                    return (
                      <ProjectImageItem
                        key={img.url}
                        img={img}
                        isSelected={isSelected}
                        imageSelectorMode={imageSelectorMode}
                        onClick={handleItemClick}
                        onDelete={handleDeleteImage}
                      />
                    );
                  })}
                </div>
              )}
            </div>

          </div>

        </div>

        {/* Footer con subida directa */}
        <div className="px-6 py-4 border-t border-white/10 bg-slate-950/20 flex justify-between items-center shrink-0">
          <div className="flex gap-3 items-center">
            <label className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-bold uppercase tracking-wider py-2.5 px-4 rounded-xl cursor-pointer transition-all active:scale-95 text-center">
              <Upload className="w-3.5 h-3.5" />
              <span>Subir archivo nuevo desde PC</span>
              <input 
                type="file" 
                multiple
                accept="image/*,.webp,.jpg,.jpeg,.png"
                onChange={async (e) => {
                  const files = Array.from(e.target.files || []);
                  if (files.length === 0) return;
                  
                  setLoading(true);
                  const uploadedItems = [];
                  
                  try {
                    const targetUploadFolder = activeCategory.startsWith('Tour: ') 
                      ? activeCategory.replace('Tour: ', '') 
                      : tourId;

                    for (let i = 0; i < files.length; i++) {
                      const file = files[i];
                      const base64 = await (imageSelectorMode === 'tour' ? optimizePanoramaImage(file) : optimizeNormalImage(file));
                      const rawName = file.name.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_-]/g, "_");
                      const finalFilename = `${Date.now()}_${rawName}.webp`;

                      const res = await fetch('/api/upload-tour-image', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          tourId: targetUploadFolder,
                          filename: finalFilename,
                          base64
                        })
                      });

                      if (res.ok) {
                        const data = await res.json();
                        uploadedItems.push({ url: data.url, filename: finalFilename });
                      } else {
                        const err = await res.json();
                        alert(`Error al subir ${file.name}: ${err.error}`);
                      }
                    }

                    if (uploadedItems.length > 0) {
                      if (imageSelectorMode === 'tour') {
                        await fetchImages(false);
                        setSelectedItems(prev => [...prev, ...uploadedItems]);
                      } else {
                        onSelect(uploadedItems);
                        onClose();
                      }
                    }
                  } catch (err) {
                    console.error(err);
                    alert('Error al optimizar y subir las imágenes.');
                  } finally {
                    setLoading(false);
                    e.target.value = '';
                  }
                }}
                className="hidden" 
              />
            </label>

            {imageSelectorMode === 'tour' && selectedItems.length > 0 && (
              <span className="text-[10px] text-gray-400 font-bold font-mono">
                {selectedItems.length} seleccionada(s)
              </span>
            )}
          </div>
          
          <div className="flex gap-2">
            <button 
              onClick={onClose}
              className="bg-slate-950 hover:bg-white/5 border border-white/10 text-gray-300 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
            >
              Cancelar
            </button>

            {imageSelectorMode === 'tour' && (
              <button
                disabled={selectedItems.length === 0}
                onClick={handleConfirmSelection}
                className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold px-5 py-2.5 rounded-xl text-xs uppercase tracking-wider transition-all disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
              >
                Añadir seleccionadas ({selectedItems.length})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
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

export default function TourEditorPage() {
  const { paramTourId } = useParams();
  const [tourId, setTourId] = useState(paramTourId || 'home');

  useEffect(() => {
    if (paramTourId) {
      setTourId(paramTourId);
    }
  }, [paramTourId]);

  const [password, setPassword] = useState('');

  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    return sessionStorage.getItem('nexus_editor_auth') === 'true';
  });

  const [scenes, setScenes] = useState({});
  const [sheetsLotes, setSheetsLotes] = useState([]);
  const [activeSceneKey, setActiveSceneKey] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [hoveredLoteIndex, setHoveredLoteIndex] = useState(null);

  // Estados para el modal personalizado de renombrado de imagen
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [renameTargetKey, setRenameTargetKey] = useState(null);
  const [renameValue, setRenameValue] = useState('');

  // Estados para la modal del selector de imágenes del proyecto
  const [imageSelectorOpen, setImageSelectorOpen] = useState(false);
  const [imageSelectorMode, setImageSelectorMode] = useState('hotspot'); // 'hotspot' | 'tour'
  const [targetHotspotIndex, setTargetHotspotIndex] = useState(null);

  // Al seleccionar una imagen desde la modal del proyecto
  const handleSelectProjectImage = (selection) => {
    const items = Array.isArray(selection) ? selection : [selection];
    if (items.length === 0) return;

    if (imageSelectorMode === 'hotspot' && targetHotspotIndex !== null) {
      // Caso 1: Asignar imagen al hotspot seleccionado (primer elemento)
      const newHotspots = [...activeScene.hotspots];
      newHotspots[targetHotspotIndex].url = items[0].url;
      const updated = {
        ...scenes,
        [activeSceneKey]: {
          ...activeScene,
          hotspots: newHotspots
        }
      };
      saveToLocal(updated, true);
    } else if (imageSelectorMode === 'tour') {
      // Caso 2: Agregar múltiples escenas 360 del recorrido
      const updated = { ...scenes };
      let lastSceneId = activeSceneKey;
      
      items.forEach((item, index) => {
        const rawName = item.filename.replace(/\.[^/.]+$/, "");
        // Crear un id de escena único concatenando timestamp secuencial
        const sceneId = rawName.toLowerCase().replace(/[^a-z0-9]/g, '_') + '_' + (Date.now() + index).toString().slice(-4);
        const initialPreset = item.preset || 'normal';
        
        updated[sceneId] = {
          nombre: rawName.replace(/^[0-9]+_/, '').replace(/_/g, ' '), // Nombre legible y limpio
          imagen: item.url,
          hotspots: [],
          heading: { x: 0, y: 0 },
          norteMagnetico: 0,
          filtro: initialPreset,
          colorSettings: {
            preset: initialPreset,
            brillo: 100,
            contraste: 100,
            saturacion: 100,
            temperatura: 0
          }
        };
        lastSceneId = sceneId;
      });

      saveToLocal(updated, true);
      setActiveSceneKey(lastSceneId);
      alert(`Se agregaron ${items.length} imágenes panorámicas al recorrido con éxito.`);
    }
  };

  useEffect(() => {
    const loadTourData = async () => {
      setIsLoading(true);
      // 1. Descargar datos de Google Sheets
      let sheetsData = [];
      try {
        sheetsData = await fetchLotesFromSheets();
        setSheetsLotes(sheetsData);
      } catch (err) {
        console.error("Error al obtener datos de Google Sheets en el editor:", err);
      }

      // Función helper para cruzar datos en caliente
      const injectSheetsData = (parsedTourData, rawSheets) => {
        if (!rawSheets || rawSheets.length === 0) return parsedTourData;
        const lowerTourId = tourId.toLowerCase();
        const targetProject = lowerTourId === 'inmobiliaria7'
          ? 'sanluis'
          : (lowerTourId.startsWith('inmobiliaria') ? 'inmobiliaria' : lowerTourId);
        const projectLotes = rawSheets.filter(l => 
          l.proyecto && l.proyecto.toString().trim().toLowerCase() === targetProject
        );
        if (projectLotes.length === 0) return parsedTourData;

        const cloned = JSON.parse(JSON.stringify(parsedTourData));
        Object.keys(cloned).forEach(sceneKey => {
          const scene = cloned[sceneKey];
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
        return cloned;
      };

      const localSaved = localStorage.getItem(`nexus_tour_data_${tourId}`);
      if (localSaved && localSaved !== 'undefined') {
        try {
          // Reemplazar en caliente rutas obsoletas a /descargas_kuula/ por /tour/
          const cleanedSaved = localSaved
            .replace(/\/descargas_kuula\//g, '/tour/')
            .replace(/\.(jpg|jpeg|png)(["'?])/gi, '.webp$2');

          if (cleanedSaved.includes('sc_colegio') || (tourId === 'altorinconada' && cleanedSaved.includes('taparachi-810'))) {
            localStorage.removeItem(`nexus_tour_data_${tourId}`);
          } else {
            const parsed = JSON.parse(cleanedSaved);
            if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
              const injected = injectSheetsData(parsed, sheetsData);
              const firstScene = Object.keys(injected)[0];
              if (firstScene) {
                setScenes(injected);
                if (cleanedSaved !== localSaved) {
                  localStorage.setItem(`nexus_tour_data_${tourId}`, cleanedSaved);
                }
                setActiveSceneKey(firstScene);
                setIsLoading(false);
                return;
              }
            }
          }
        } catch (e) {
          console.error(e);
        }
      }

      // Intentar cargar desde el archivo físico
      const tourUrls = [
        `${import.meta.env.BASE_URL.replace(/\/$/, "")}/tours/${tourId}.json`,
        `/tours/${tourId}.json`,
        `/src/data/tours/${tourId}.json`
      ];

      for (const url of tourUrls) {
        try {
          const res = await fetch(url);
          if (res.ok) {
            const parsed = await res.json();
            if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
              const injected = injectSheetsData(parsed, sheetsData);
              const firstScene = Object.keys(injected)[0];
              if (firstScene) {
                setScenes(injected);
                setActiveSceneKey(firstScene);
                localStorage.setItem(`nexus_tour_data_${tourId}`, JSON.stringify(parsed));
                setIsLoading(false);
                return;
              }
            }
          }
        } catch (e) {
          console.warn(`No se pudo cargar tour desde ${url}:`, e);
        }
      }

      const injectedFallback = injectSheetsData(initialTourData, sheetsData);
      setScenes(injectedFallback);
      setActiveSceneKey('sala');
      setIsLoading(false);
    };

    loadTourData();
  }, [tourId]);
  const [contextMenu, setContextMenu] = useState(null); // { x, y, index }
  const [activeHotspotIndex, setActiveHotspotIndex] = useState(null);
  const [activeHotspotTab, setActiveHotspotTab] = useState('contenido');
  const [galleryContextMenu, setGalleryContextMenu] = useState(null); // { x, y, sceneKey }

  useEffect(() => {
    setActiveHotspotTab('contenido');
  }, [activeHotspotIndex]);
  
  const [activeTab, setActiveTab] = useState('elementos');

  const [isDragging, setIsDragging] = useState(false);

  const [zoomFov, setZoomFov] = useState(75);
  const [isHeadingSavedFeedback, setIsHeadingSavedFeedback] = useState(false);
  const [isFinishedSavedFeedback, setIsFinishedSavedFeedback] = useState(false);
  const [isNorthSavedFeedback, setIsNorthSavedFeedback] = useState(false);
  
  // Referencia para drag and drop del recorrido
  const draggedSceneKeyRef = useRef(null);
  
  // Referencia para OrbitControls
  const orbitRef = useRef(null);
  // Referencia para capturar la cámara activa de Three.js
  const cameraRef = useRef(null);
  // Referencia para la brújula en tiempo real
  const compassRef = useRef(null);
  // Referencia para el contenedor exacto del Canvas 3D
  const canvasContainerRef = useRef(null);

  // Referencias para diferenciar click de drag
  const isDraggingHotspot = useRef(false);
  const dragIndex = useRef(null);
  const dragStartClient = useRef({ x: 0, y: 0, moved: false });
  const dragVertexIndex = useRef({ hotspotIndex: null, vertexIndex: null });

  const activeScene = scenes[activeSceneKey] || { nombre: '', imagen: '', hotspots: [], heading: { x: 0, y: 0 }, norteMagnetico: 0, filtro: 'normal' };
  const displayImage = activeScene.imagen ? (activeScene.imagen.startsWith('http') || activeScene.imagen.startsWith('data:') ? activeScene.imagen : `${import.meta.env.BASE_URL.replace(/\/$/, "")}${activeScene.imagen}`) : '';


  // Referencia para el guardado diferido (evitar lag al arrastrar sliders)
  const saveTimeoutRef = useRef(null);

  // Persistencia local con debounce para evitar lag en operaciones de alta frecuencia
  const saveToLocal = (newScenes, immediate = false) => {
    setScenes(newScenes);
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    
    if (immediate) {
      localStorage.setItem(`nexus_tour_data_${tourId}`, JSON.stringify(newScenes));
    } else {
      saveTimeoutRef.current = setTimeout(() => {
        localStorage.setItem(`nexus_tour_data_${tourId}`, JSON.stringify(newScenes));
      }, 300); // 300ms de debounce
    }
  };

  // Manejador global de eventos de puntero (move y up) para asegurar que el arrastre no se corte ni dé saltos
  useEffect(() => {
    const handleGlobalPointerMove = (e) => {
      if (dragVertexIndex.current.hotspotIndex !== null || isDraggingHotspot.current) {
        handlePointerMoveContainer(e);
      }
    };

    const handleGlobalPointerUp = () => {
      if (dragVertexIndex.current.hotspotIndex !== null) {
        dragVertexIndex.current = { hotspotIndex: null, vertexIndex: null };
        setIsDragging(false);
        saveToLocal(scenes);
      }
      if (isDraggingHotspot.current) {
        isDraggingHotspot.current = false;
        dragIndex.current = null;
        setIsDragging(false);
        saveToLocal(scenes);
      }
    };

    window.addEventListener('pointermove', handleGlobalPointerMove);
    window.addEventListener('pointerup', handleGlobalPointerUp);
    return () => {
      window.removeEventListener('pointermove', handleGlobalPointerMove);
      window.removeEventListener('pointerup', handleGlobalPointerUp);
    };
  }, [scenes, activeSceneKey]);

  // Obtener punto central del campo visual de la cámara para insertar elementos
  const getSpawnPosition = () => {
    const dir = new THREE.Vector3();
    if (cameraRef.current) {
      cameraRef.current.getWorldDirection(dir);
    } else {
      dir.set(0, 0, -1);
    }
    return [
      Math.round(dir.x * 20 * 100) / 100,
      Math.round(dir.y * 20 * 100) / 100,
      Math.round(dir.z * 20 * 100) / 100
    ];
  };

  // Agregar hotspot nuevo al frente
  const handleAddHotspot = () => {
    const newHs = {
      tipo: 'hotspot',
      posicion: getSpawnPosition(),
      destino: '_self',
      texto: 'Siguiente estancia',
      opacidad: 1.0,
      escala: 1.0,
      icono: 'ArrowRight',
      color: '#f59e0b',
      inclinacion: 0,
      posicionTipo: '2d',
      escalaZoom: false,
      sombra: true,
      fijo: false,
      negrita: false,
      cursiva: false,
      mostrarTextoSiempre: true,
      fuente: 'Montserrat'
    };
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: [...(activeScene.hotspots || []), newHs]
      }
    };
    saveToLocal(updated);
    setActiveHotspotIndex((activeScene.hotspots || []).length);
    setActiveTab('elementos');
  };

  // Agregar complemento de texto
  const handleAddTextComplement = () => {
    const newText = {
      tipo: 'texto',
      posicion: getSpawnPosition(),
      texto: 'Información del espacio',
      colorTexto: '#ffffff',
      colorFondo: '#0f172a',
      opacidad: 0.9,
      escala: 1.0,
      inclinacion: 0,
      posicionTipo: '2d',
      escalaZoom: false,
      sombra: true,
      fijo: false,
      negrita: true,
      cursiva: false,
      mostrarTextoSiempre: true,
      fuente: 'Montserrat'
    };
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: [...(activeScene.hotspots || []), newText]
      }
    };
    saveToLocal(updated);
    setActiveHotspotIndex((activeScene.hotspots || []).length);
    setActiveTab('elementos');
  };

  // Agregar complemento de imagen
  const handleAddImageComplement = () => {
    const newImage = {
      tipo: 'imagen',
      posicion: getSpawnPosition(),
      url: 'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?q=80&w=600&auto=format&fit=crop',
      ancho: 200,
      alto: 150,
      opacidad: 1.0,
      escala: 1.0,
      inclinacion: 0,
      posicionTipo: '2d',
      escalaZoom: false,
      sombra: true,
      fijo: false
    };
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: [...(activeScene.hotspots || []), newImage]
      }
    };
    saveToLocal(updated);
    setActiveHotspotIndex((activeScene.hotspots || []).length);
    setActiveTab('elementos');
  };

  // Clic derecho para abrir menú contextual
  const handleContextMenu = (e, index) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      index
    });
    setActiveHotspotIndex(index);
    setActiveTab('elementos');
  };

  // Calcular 4 vértices iniciales en abanico frente a la cámara para polígonos
  const getSpawnPolygonVertices = () => {
    const dir = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    if (cameraRef.current) {
      cameraRef.current.getWorldDirection(dir);
    } else {
      dir.set(0, 0, -1);
    }
    const right = new THREE.Vector3().crossVectors(dir, up).normalize();
    const localUp = new THREE.Vector3().crossVectors(right, dir).normalize();

    const size = 3.5;
    const dist = 20;
    const center = dir.clone().multiplyScalar(dist);

    const p0 = center.clone().add(right.clone().multiplyScalar(-size)).add(localUp.clone().multiplyScalar(size)).normalize().multiplyScalar(dist);
    const p1 = center.clone().add(right.clone().multiplyScalar(size)).add(localUp.clone().multiplyScalar(size)).normalize().multiplyScalar(dist);
    const p2 = center.clone().add(right.clone().multiplyScalar(size)).add(localUp.clone().multiplyScalar(-size)).normalize().multiplyScalar(dist);
    const p3 = center.clone().add(right.clone().multiplyScalar(-size)).add(localUp.clone().multiplyScalar(-size)).normalize().multiplyScalar(dist);

    return [
      [parseFloat(p0.x.toFixed(2)), parseFloat(p0.y.toFixed(2)), parseFloat(p0.z.toFixed(2))],
      [parseFloat(p1.x.toFixed(2)), parseFloat(p1.y.toFixed(2)), parseFloat(p1.z.toFixed(2))],
      [parseFloat(p2.x.toFixed(2)), parseFloat(p2.y.toFixed(2)), parseFloat(p2.z.toFixed(2))],
      [parseFloat(p3.x.toFixed(2)), parseFloat(p3.y.toFixed(2)), parseFloat(p3.z.toFixed(2))]
    ];
  };

  // Calcular 2 vértices iniciales para línea
  const getSpawnLineVertices = () => {
    const dir = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    if (cameraRef.current) {
      cameraRef.current.getWorldDirection(dir);
    } else {
      dir.set(0, 0, -1);
    }
    const right = new THREE.Vector3().crossVectors(dir, up).normalize();
    const dist = 20;
    const center = dir.clone().multiplyScalar(dist);

    const p0 = center.clone().add(right.clone().multiplyScalar(-4)).normalize().multiplyScalar(dist);
    const p1 = center.clone().add(right.clone().multiplyScalar(4)).normalize().multiplyScalar(dist);

    return [
      [parseFloat(p0.x.toFixed(2)), parseFloat(p0.y.toFixed(2)), parseFloat(p0.z.toFixed(2))],
      [parseFloat(p1.x.toFixed(2)), parseFloat(p1.y.toFixed(2)), parseFloat(p1.z.toFixed(2))]
    ];
  };

  // Agregar Polígono / Lote 3D
  const handleAddPolygon = () => {
    const newPoly = {
      tipo: 'poligono',
      vertices: getSpawnPolygonVertices(),
      color: '#22c55e',
      opacidad: 0.45,
      colorBorde: '#ffffff',
      grosorBorde: 2,
      texto: 'Lote 1',
      manzana: 'A',
      lote: '1',
      estado: 'Disponible',
      precio: '',
      area: '',
      fijo: false
    };
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: [...(activeScene.hotspots || []), newPoly]
      }
    };
    saveToLocal(updated);
    setActiveHotspotIndex((activeScene.hotspots || []).length);
    setActiveTab('elementos');
  };

  // Agregar Línea de Tramo / Delimitación
  const handleAddLine = () => {
    const newLine = {
      tipo: 'linea',
      vertices: getSpawnLineVertices(),
      colorBorde: '#ffffff',
      grosorBorde: 3,
      texto: 'Tramo de calle',
      fijo: false
    };
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: [...(activeScene.hotspots || []), newLine]
      }
    };
    saveToLocal(updated);
    setActiveHotspotIndex((activeScene.hotspots || []).length);
    setActiveTab('elementos');
  };

  // Añadir un vértice a un polígono o línea existente (extender ruta hacia adelante)
  const handleAddVertex = (hotspotIdx) => {
    const newHotspots = [...(activeScene.hotspots || [])];
    const item = newHotspots[hotspotIdx];
    if (!item || !item.vertices || item.vertices.length < 1) return;

    let newPoint;
    if (item.tipo === 'linea') {
      // Para línea de recorrido: proyectar un paso adelante en la dirección del tramo
      const len = item.vertices.length;
      if (len >= 2) {
        const pPenultimo = new THREE.Vector3(...item.vertices[len - 2]);
        const pUltimo = new THREE.Vector3(...item.vertices[len - 1]);
        const direccion = new THREE.Vector3().subVectors(pUltimo, pPenultimo).normalize();
        // Avanzar 3 unidades hacia adelante y reproyectar a la esfera (radio 20)
        const extendido = pUltimo.clone().add(direccion.multiplyScalar(3.5)).normalize().multiplyScalar(20);
        newPoint = [
          parseFloat(extendido.x.toFixed(2)),
          parseFloat(extendido.y.toFixed(2)),
          parseFloat(extendido.z.toFixed(2))
        ];
      } else {
        const p0 = new THREE.Vector3(...item.vertices[0]);
        const p1 = p0.clone().add(new THREE.Vector3(2, 0, 0)).normalize().multiplyScalar(20);
        newPoint = [
          parseFloat(p1.x.toFixed(2)),
          parseFloat(p1.y.toFixed(2)),
          parseFloat(p1.z.toFixed(2))
        ];
      }
    } else {
      // Para polígono: punto medio entre el último y el primer vértice
      const last = item.vertices[item.vertices.length - 1];
      const first = item.vertices[0];
      newPoint = [
        parseFloat(((last[0] + first[0]) / 2).toFixed(2)),
        parseFloat(((last[1] + first[1]) / 2).toFixed(2)),
        parseFloat(((last[2] + first[2]) / 2).toFixed(2))
      ];
    }

    const newVertices = [...item.vertices, newPoint];
    newHotspots[hotspotIdx] = {
      ...item,
      vertices: newVertices
    };
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: newHotspots
      }
    };
    saveToLocal(updated);
  };

  // Eliminar un vértice de un polígono o línea
  const handleDeleteVertex = (hotspotIdx, vertexIdx) => {
    const newHotspots = [...(activeScene.hotspots || [])];
    const item = newHotspots[hotspotIdx];
    if (!item || !item.vertices) return;
    const minVertices = item.tipo === 'linea' ? 2 : 3;
    if (item.vertices.length <= minVertices) {
      alert(`Un ${item.tipo} debe tener al menos ${minVertices} vértices.`);
      return;
    }

    const targetIdx = vertexIdx !== undefined ? vertexIdx : item.vertices.length - 1;
    const newVertices = item.vertices.filter((_, idx) => idx !== targetIdx);
    newHotspots[hotspotIdx] = {
      ...item,
      vertices: newVertices
    };
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: newHotspots
      }
    };
    saveToLocal(updated);
  };

  const handleVertexDragStart = (hotspotIndex, vertexIndex) => {
    dragVertexIndex.current = { hotspotIndex, vertexIndex };
    setIsDragging(true);
  };

  // Mover el punto interactivo seleccionado por drag
  const handlePointerMoveContainer = (e) => {
    if (!cameraRef.current) return;
    if (!isDraggingHotspot.current && dragVertexIndex.current.hotspotIndex === null) return;

    // Usar el elemento canvas real para dimensiones y bounding rect exactos
    const containerElem = canvasContainerRef.current?.querySelector('canvas') || canvasContainerRef.current || e.currentTarget;
    if (!containerElem) return;
    const rect = containerElem.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    const mouse = new THREE.Vector2(x, y);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(mouse, cameraRef.current);

    // En panoramas 360, el vector de dirección desde la cámara representa la dirección visual exacta.
    // Proyectar multiplicando por el radio esférico (20) elimina cualquier distorsión de paralaje por desfase del origen.
    const dir = raycaster.ray.direction.clone().normalize();
    const intersectionPoint = dir.multiplyScalar(20);

    if (intersectionPoint && !isNaN(intersectionPoint.x)) {
      // Caso 1: Arrastrar un vértice de polígono / línea
      if (dragVertexIndex.current.hotspotIndex !== null && dragVertexIndex.current.vertexIndex !== null) {
        const { hotspotIndex, vertexIndex } = dragVertexIndex.current;
        setScenes(prevScenes => {
          const currentScene = prevScenes[activeSceneKey];
          if (!currentScene || !currentScene.hotspots) return prevScenes;
          const newHotspots = [...currentScene.hotspots];
          const item = newHotspots[hotspotIndex];
          if (!item || !item.vertices || !item.vertices[vertexIndex] || item.fijo) return prevScenes;

          const newVertices = [...item.vertices];
          newVertices[vertexIndex] = [
            parseFloat(intersectionPoint.x.toFixed(2)),
            parseFloat(intersectionPoint.y.toFixed(2)),
            parseFloat(intersectionPoint.z.toFixed(2))
          ];
          newHotspots[hotspotIndex] = {
            ...item,
            vertices: newVertices
          };
          return {
            ...prevScenes,
            [activeSceneKey]: {
              ...currentScene,
              hotspots: newHotspots
            }
          };
        });
        return;
      }

      // Caso 2: Arrastrar un punto interactivo tradicional (requiere arrastre real >= 6px para evitar saltos por clic accidental)
      if (isDraggingHotspot.current && dragIndex.current !== null) {
        if (!dragStartClient.current.moved) {
          const dist = Math.hypot(
            e.clientX - dragStartClient.current.x,
            e.clientY - dragStartClient.current.y
          );
          if (dist < 6) return;
          dragStartClient.current.moved = true;
        }

        setScenes(prevScenes => {
          const currentScene = prevScenes[activeSceneKey];
          if (!currentScene || !currentScene.hotspots) return prevScenes;
          const newHotspots = [...currentScene.hotspots];
          const item = newHotspots[dragIndex.current];
          if (!item || item.fijo) return prevScenes;

          newHotspots[dragIndex.current] = {
            ...item,
            posicion: [
              parseFloat(intersectionPoint.x.toFixed(2)),
              parseFloat(intersectionPoint.y.toFixed(2)),
              parseFloat(intersectionPoint.z.toFixed(2))
            ]
          };
          return {
            ...prevScenes,
            [activeSceneKey]: {
              ...currentScene,
              hotspots: newHotspots
            }
          };
        });
      }
    }
  };

  const handlePointerUpContainer = () => {
    if (dragVertexIndex.current.hotspotIndex !== null) {
      saveToLocal(scenes);
      dragVertexIndex.current = { hotspotIndex: null, vertexIndex: null };
      setIsDragging(false);
    }
    if (isDraggingHotspot.current) {
      if (dragStartClient.current.moved) {
        saveToLocal(scenes);
      }
      isDraggingHotspot.current = false;
      dragIndex.current = null;
      dragStartClient.current = { x: 0, y: 0, moved: false };
      setIsDragging(false);
    }
  };

  // Opción del menú contextual: Fijar / Desfijar
  const handleToggleLock = (index) => {
    const newHotspots = [...activeScene.hotspots];
    newHotspots[index].fijo = !newHotspots[index].fijo;
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: newHotspots
      }
    };
    saveToLocal(updated);
    setContextMenu(null);
  };

  // Opción del menú contextual: Deshacer / Eliminar
  const handleDeleteHotspot = (index) => {
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: activeScene.hotspots.filter((_, idx) => idx !== index)
      }
    };
    saveToLocal(updated);
    setContextMenu(null);
    if (activeHotspotIndex === index) {
      setActiveHotspotIndex(null);
    }
  };

  // Duplicar Hotspot/Elemento
  const handleDuplicateHotspot = (index) => {
    const hotspotToDuplicate = activeScene.hotspots[index];
    if (!hotspotToDuplicate) return;

    // Clonar en profundidad el hotspot
    const cloned = JSON.parse(JSON.stringify(hotspotToDuplicate));

    // Desplazar la posición ligeramente para evitar superposición exacta
    if (cloned.posicion) {
      cloned.posicion[0] = Math.round((cloned.posicion[0] + 0.8) * 100) / 100;
      cloned.posicion[1] = Math.round((cloned.posicion[1] + 0.8) * 100) / 100;
    }

    if (cloned.texto) {
      cloned.texto = cloned.texto + " (copia)";
    }

    const newHotspots = [...activeScene.hotspots];
    // Insertamos el duplicado después del original
    newHotspots.splice(index + 1, 0, cloned);

    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: newHotspots
      }
    };

    saveToLocal(updated, true);
    // Cambiar la selección al hotspot duplicado y abrir la pestaña de contenido
    setActiveHotspotIndex(index + 1);
    setActiveHotspotTab('contenido');
  };

  // Enfocar Hotspot en el visor 3D
  const handleFocusHotspot = (posicion) => {
    if (!posicion || !cameraRef.current || !orbitRef.current) return;
    const [x, y, z] = posicion;
    
    // Normalizar la dirección hacia el hotspot
    const direction = new THREE.Vector3(x, y, z).normalize();
    const radius = 0.1; // Radio de distancia de la cámara respecto al origen
    
    // Posicionar la cámara en el lado opuesto de la esfera, mirando hacia el hotspot (origen)
    cameraRef.current.position.set(-direction.x * radius, -direction.y * radius, -direction.z * radius);
    cameraRef.current.lookAt(0, 0, 0);
    
    orbitRef.current.target.set(0, 0, 0);
    orbitRef.current.update();
  };

  // Ajustar transparencia
  const handleOpacityChange = (index, value) => {
    const newHotspots = [...activeScene.hotspots];
    newHotspots[index].opacidad = parseFloat(value);
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: newHotspots
      }
    };
    saveToLocal(updated);
  };

  // Ajustar escala/zoom individual del hotspot
  const handleScaleChange = (index, value) => {
    const newHotspots = [...activeScene.hotspots];
    newHotspots[index].escala = parseFloat(value);
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: newHotspots
      }
    };
    saveToLocal(updated);
  };

  // Cambiar Destino de un Hotspot
  const handleTargetChange = (index, target) => {
    const newHotspots = [...activeScene.hotspots];
    newHotspots[index].destino = target;
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: newHotspots
      }
    };
    saveToLocal(updated);
  };

  // Cambiar Nombre/Texto de un Hotspot
  const handleTextChange = (index, text) => {
    const newHotspots = [...activeScene.hotspots];
    newHotspots[index].texto = text;
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: newHotspots
      }
    };
    saveToLocal(updated);
  };

  // Agregar Lote de Terreno nuevo en la escena
  const handleAddLote = () => {
    const newLote = {
      tipo: 'lote',
      posicion: getSpawnPosition(),
      manzana: 'A',
      lote: '1',
      estado: 'Disponible',
      precio: '',
      area: '',
      color: '#22c55e', // Verde para disponible por defecto
      opacidad: 1.0,
      escala: 1.0,
      inclinacion: 0,
      posicionTipo: '2d',
      escalaZoom: false,
      sombra: true,
      fijo: false,
      negrita: true,
      cursiva: false,
      mostrarTextoSiempre: true,
      fuente: 'Montserrat'
    };
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: [...(activeScene.hotspots || []), newLote]
      }
    };
    saveToLocal(updated);
    setActiveHotspotIndex((activeScene.hotspots || []).length);
    setActiveTab('elementos');
  };

  // Agregar Manzana nueva en la escena
  const handleAddManzana = () => {
    const newManzana = {
      tipo: 'manzana',
      posicion: getSpawnPosition(),
      texto: 'MZ A',
      colorTexto: '#ffffff',
      colorFondo: '#3b82f6', // Azul por defecto
      opacidad: 1.0,
      escala: 1.0,
      inclinacion: 0,
      posicionTipo: '2d',
      escalaZoom: false,
      sombra: true,
      fijo: false,
      negrita: true,
      cursiva: false,
      mostrarTextoSiempre: true,
      fuente: 'Montserrat'
    };
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: [...(activeScene.hotspots || []), newManzana]
      }
    };
    saveToLocal(updated);
    setActiveHotspotIndex((activeScene.hotspots || []).length);
    setActiveTab('elementos');
  };

  // Cambiar cualquier propiedad de un hotspot/elemento de forma genérica
  const handleFieldChange = (index, field, value) => {
    const newHotspots = [...activeScene.hotspots];
    const updatedHotspot = {
      ...newHotspots[index],
      [field]: value
    };

    // Si es un lote o polígono y cambia la manzana o el número de lote, intentar sincronizar con Google Sheets
    if ((updatedHotspot.tipo === 'lote' || updatedHotspot.tipo === 'poligono') && (field === 'manzana' || field === 'lote')) {
      const targetManzana = field === 'manzana' ? value.toUpperCase() : (updatedHotspot.manzana || '');
      const targetLote = field === 'lote' ? value : (updatedHotspot.lote || '');

      const match = sheetsLotes.find(l => 
        l.proyecto && l.proyecto.toString().trim().toLowerCase() === tourId.toLowerCase() &&
        l.manzana && l.manzana.toString().trim().toUpperCase() === targetManzana.toString().trim().toUpperCase() &&
        l.lote && l.lote.toString().trim() === targetLote.toString().trim()
      );

      if (match) {
        updatedHotspot.estado = match.estado || updatedHotspot.estado;
        updatedHotspot.precio = match.precio || updatedHotspot.precio;
        updatedHotspot.area = match.area || updatedHotspot.area;
        updatedHotspot.color = getColorForEstado(match.estado);
      }
    }
    
    // Si se modifica el estado del lote manualmente (fallback), actualizar automáticamente su color
    if (field === 'estado') {
      updatedHotspot.color = getColorForEstado(value);
    }

    newHotspots[index] = updatedHotspot;

    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        hotspots: newHotspots
      }
    };
    saveToLocal(updated);
  };

  // Modificar Norte Magnético de la escena
  const handleNorteChange = (val) => {
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        norteMagnetico: parseInt(val) || 0
      }
    };
    saveToLocal(updated);
  };

  // Capturar vista inicial actual de la cámara
  const handleCaptureHeading = () => {
    if (orbitRef.current) {
      const azimuth = orbitRef.current.getAzimuthalAngle();
      const polar = orbitRef.current.getPolarAngle();
      
      const degY = Math.round((azimuth * 180) / Math.PI);
      const degX = Math.round(((polar - Math.PI / 2) * 180) / Math.PI);
      
      const updated = {
        ...scenes,
        [activeSceneKey]: {
          ...activeScene,
          heading: { x: degX, y: degY }
        }
      };
      saveToLocal(updated);
      
      setIsHeadingSavedFeedback(true);
      setTimeout(() => {
        setIsHeadingSavedFeedback(false);
      }, 1500);
    }
  };

  // Actualizar coordenadas manuales de la vista inicial
  const handleManualHeadingChange = (axis, val) => {
    const heading = activeScene.heading || { x: 0, y: 0 };
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        heading: {
          ...heading,
          [axis]: parseInt(val) || 0
        }
      }
    };
    saveToLocal(updated);
  };

  // Guardar orientación del Norte Magnético manualmente
  const handleManualNorthChange = (val) => {
    let angle = parseInt(val) || 0;
    angle = (angle + 360) % 360;
    const updated = {
      ...scenes,
      [activeSceneKey]: {
        ...activeScene,
        northOffset: angle
      }
    };
    saveToLocal(updated);
  };

  // Capturar el Norte Magnético en la orientación actual de la cámara
  const handleCaptureNorth = () => {
    const controls = orbitRef.current;
    if (controls) {
      const azimuth = controls.getAzimuthalAngle() || 0;
      // Convertir azimut a grados (normalizado 0 a 359)
      let azimuthDeg = Math.round((azimuth * 180) / Math.PI);
      const normalizedDeg = (azimuthDeg + 360) % 360;

      const updated = {
        ...scenes,
        [activeSceneKey]: {
          ...activeScene,
          northOffset: normalizedDeg
        }
      };
      saveToLocal(updated, true);

      setIsNorthSavedFeedback(true);
      setTimeout(() => {
        setIsNorthSavedFeedback(false);
      }, 1500);
    }
  };

  // Subir Nueva Imagen (Guardado físico local con compresión y optimización en cliente WebP)
  const handleImageUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      // Optimizar y comprimir en el cliente usando canvas a formato WebP
      const base64 = await optimizePanoramaImage(file);
      
      // Extensión .webp para máxima compresión y fidelidad
      const rawName = file.name.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_-]/g, "_");
      const finalFilename = `${Date.now()}_${rawName}.webp`;

      const res = await fetch('/api/upload-tour-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tourId,
          filename: finalFilename,
          base64
        })
      });
      if (res.ok) {
        const data = await res.json();
        const sceneId = rawName.toLowerCase().replace(/[^a-z0-9]/g, '_');
        const updated = {
          ...scenes,
          [sceneId]: {
            nombre: rawName,
            imagen: data.url, // Dirección física local (/tour/...)
            hotspots: [],
            heading: { x: 0, y: 0 },
            norteMagnetico: 0,
            filtro: 'normal'
          }
        };
        saveToLocal(updated, true);
        setActiveSceneKey(sceneId);
        alert(`Imagen panorámica "${file.name}" optimizada a WebP con éxito y guardada en: public/tour/${tourId}/`);
      } else {
        const err = await res.json();
        alert(`Error al subir imagen: ${err.error}`);
      }
    } catch (err) {
      console.error(err);
      alert('Error al procesar u optimizar la imagen panorámica.');
    }
  };

  // Subir imagen del complemento de tarjeta de imagen (WebP)
  const handleHotspotImageUpload = async (e, index) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      // Optimizar la imagen antes de subirla
      const base64 = await optimizeNormalImage(file);
      
      const rawName = file.name.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_-]/g, "_");
      const finalFilename = `${Date.now()}_${rawName}.webp`;

      const res = await fetch('/api/upload-tour-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tourId,
          filename: finalFilename,
          base64
        })
      });
      if (res.ok) {
        const data = await res.json();
        const newHotspots = [...activeScene.hotspots];
        newHotspots[index].url = data.url;
        const updated = {
          ...scenes,
          [activeSceneKey]: {
            ...activeScene,
            hotspots: newHotspots
          }
        };
        saveToLocal(updated, true);
      } else {
        const err = await res.json();
        alert(`Error al subir imagen: ${err.error}`);
      }
    } catch (err) {
      console.error(err);
      alert('Error al procesar la imagen.');
    }
  };

  // Botón Terminado: Guardar configuración en archivo JSON físico
  const handleFinished = async () => {
    try {
      const res = await fetch('/api/save-tour-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tourId, scenes })
      });
      if (res.ok) {
        // Guardar copia local también
        localStorage.setItem(`nexus_tour_data_${tourId}`, JSON.stringify(scenes));
        setIsFinishedSavedFeedback(true);
        setTimeout(() => {
          setIsFinishedSavedFeedback(false);
        }, 1500);
      } else {
        const err = await res.json();
        alert(`Error al guardar: ${err.error}`);
      }
    } catch (e) {
      console.error(e);
      alert('Error de conexión al intentar guardar en disco.');
    }
  };

  // Controladores para Drag and Drop de la galería inferior (reordenación de estancias)
  const handleDragStart = (e, key) => {
    draggedSceneKeyRef.current = key;
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handleDrop = (e, targetKey) => {
    e.preventDefault();
    const draggedKey = draggedSceneKeyRef.current;
    if (!draggedKey || draggedKey === targetKey) return;

    const keys = Object.keys(scenes);
    const draggedIdx = keys.indexOf(draggedKey);
    const targetIdx = keys.indexOf(targetKey);
    if (draggedIdx === -1 || targetIdx === -1) return;

    const newKeys = [...keys];
    newKeys.splice(draggedIdx, 1);
    newKeys.splice(targetIdx, 0, draggedKey);

    const updated = {};
    newKeys.forEach(k => {
      updated[k] = scenes[k];
    });
    saveToLocal(updated);
    draggedSceneKeyRef.current = null;
  };

  // Clic derecho sobre una miniatura de la galería inferior
  const handleGalleryContextMenu = (e, key) => {
    e.preventDefault();
    e.stopPropagation();
    setGalleryContextMenu({
      x: e.clientX,
      y: e.clientY,
      sceneKey: key
    });
  };

  // Eliminar una escena completa de la galería
  const handleDeleteScene = (sceneKey) => {
    const newScenes = { ...scenes };
    delete newScenes[sceneKey];
    
    if (activeSceneKey === sceneKey) {
      const remainingKeys = Object.keys(newScenes);
      if (remainingKeys.length > 0) {
        setActiveSceneKey(remainingKeys[0]);
      }
    }
    saveToLocal(newScenes);
    setGalleryContextMenu(null);
  };

  // Renombrar una escena en la galería (abre modal personalizado)
  const handleRenameScene = (sceneKey) => {
    const sc = scenes[sceneKey];
    if (!sc) return;
    setRenameTargetKey(sceneKey);
    setRenameValue(sc.nombre);
    setRenameModalOpen(true);
  };

  const handleRenameConfirm = () => {
    if (renameTargetKey && renameValue.trim() !== "") {
      const sc = scenes[renameTargetKey];
      if (sc) {
        const updated = {
          ...scenes,
          [renameTargetKey]: {
            ...sc,
            nombre: renameValue.trim()
          }
        };
        saveToLocal(updated, true);
      }
    }
    setRenameModalOpen(false);
    setRenameTargetKey(null);
  };

  // Limpiar menús contextuales al hacer clic fuera
  useEffect(() => {
    const closeMenus = () => {
      setContextMenu(null);
      setGalleryContextMenu(null);
    };
    window.addEventListener('click', closeMenus);
    return () => window.removeEventListener('click', closeMenus);
  }, []);

  return (
    <div className="fixed inset-0 w-full h-full z-[9999] bg-slate-950 flex flex-col font-sans select-none text-gray-300 overflow-hidden">
      
      {/* 1. Header Superior */}
      <div className="bg-slate-900 border-b border-white/10 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] text-amber-400 font-bold uppercase tracking-widest font-mono">Editor Interno de Recorrido 3D</span>
            <h1 className="text-white text-base font-bold tracking-tight">Nexus Rise 360° Studio</h1>
          </div>
        </div>

        <button 
          onClick={handleFinished}
          className={`font-bold text-xs px-6 py-3 rounded-full uppercase tracking-wider transition-all shadow-lg flex items-center gap-2 cursor-pointer active:scale-95 ${
            isFinishedSavedFeedback 
              ? 'bg-green-500 text-slate-950 shadow-[0_0_20px_rgba(34,197,94,0.4)] animate-pulse' 
              : 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.25)]'
          }`}
        >
          <Save className="w-4 h-4" />
          {isFinishedSavedFeedback ? "✓ ¡Copiado y Guardado!" : "Terminado y Guardar"}
        </button>
      </div>

      {/* 2. Cuerpo del Editor (Visor Flexible + Panel Lateral Fijo Ergonómico) */}
      <div className="flex-1 flex flex-row overflow-hidden relative">
        
        {/* Visor de Edición (Ocupa todo el espacio restante disponible) */}
        <div className="flex-1 min-w-0 h-full relative flex flex-col bg-black">
          
          {/* Espacio del Canvas 3D */}
          <div 
            ref={canvasContainerRef}
            className="flex-1 w-full relative overflow-hidden"
            onPointerMove={handlePointerMoveContainer}
            onPointerUp={handlePointerUpContainer}
          >
            {isLoading && (
              <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/95 backdrop-blur-sm transition-all duration-300">
                <div className="relative flex items-center justify-center w-16 h-16 mb-4">
                  <div className="absolute w-full h-full border-4 border-amber-500/20 rounded-full animate-pulse"></div>
                  <div className="absolute w-full h-full border-4 border-t-amber-400 rounded-full animate-spin"></div>
                  <Compass className="w-6 h-6 text-amber-400 animate-pulse" />
                </div>
                <h4 className="text-white font-bold text-sm tracking-wide uppercase font-display select-none">Cargando Panorama 3D</h4>
                <p className="text-gray-400 text-xs mt-1 select-none">Sincronizando con Google Sheets...</p>
              </div>
            )}
            <CanvasErrorBoundary resetKey={activeSceneKey + (displayImage || '')}>
            <Canvas 
              camera={{ position: [0, 0, 0.1] }}
              dpr={[1, 2]}
              onCreated={bindZoomSafePointerEvents}
              className="w-full h-full"
              style={{ filter: getFilterCss(activeScene?.filtro, activeScene?.colorSettings) }}
              gl={{ 
                antialias: true, 
                toneMapping: THREE.ACESFilmicToneMapping, 
                toneMappingExposure: 1.05,
                preserveDrawingBuffer: true
              }}
            >
              <Suspense fallback={<LoaderFallback />}>
                {displayImage && <PanoramaSphere imagePath={displayImage} />}
                
                {(!imageSelectorOpen && !renameModalOpen) && activeScene.hotspots?.map((hs, index) => {
                  const itemTipo = hs.tipo || 'hotspot';

                  // Renderizado de Polígonos 3D y Líneas de Tramo
                  if (itemTipo === 'poligono' || itemTipo === 'linea') {
                    const sheetsLoteMatch = sheetsLotes.find(l => 
                      l.proyecto && l.proyecto.toString().trim().toLowerCase() === tourId.toLowerCase() &&
                      l.manzana && l.manzana.toString().trim().toUpperCase() === (hs.manzana || '').toString().trim().toUpperCase() &&
                      l.lote && l.lote.toString().trim() === (hs.lote || '').toString().trim()
                    );

                    const estadoFinal = sheetsLoteMatch?.estado || hs.estado;
                    const colorFinal = sheetsLoteMatch ? getColorForEstado(sheetsLoteMatch.estado) : (hs.color || '#22c55e');

                    return (
                      <Polygon3D
                        key={index}
                        index={index}
                        vertices={hs.vertices || []}
                        color={itemTipo === 'linea' ? (hs.color || '#f59e0b') : colorFinal}
                        opacidad={hs.opacidad ?? 0.8}
                        colorBorde={itemTipo === 'linea' ? (hs.color || '#f59e0b') : (hs.colorBorde || '#ffffff')}
                        grosorBorde={hs.grosorBorde || 3}
                        esLinea={itemTipo === 'linea'}
                        mostrarEtiqueta={hs.mostrarEtiqueta}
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
                        isSelected={activeHotspotIndex === index}
                        isEditor={true}
                        onSelect={(idx) => {
                          setActiveHotspotIndex(idx);
                          setActiveTab('elementos');
                        }}
                        onVertexDragStart={handleVertexDragStart}
                        datosLote={{
                          manzana: hs.manzana,
                          lote: hs.lote,
                          estado: estadoFinal,
                          precio: sheetsLoteMatch?.precio || hs.precio,
                          area: sheetsLoteMatch?.area || hs.area,
                          texto: hs.texto,
                          color: colorFinal
                        }}
                      />
                    );
                  }

                  const shadowFilter = hs.sombra 
                    ? 'drop-shadow(0 10px 15px rgba(0,0,0,0.65))' 
                    : 'none';
                  
                  const isTransform = (hs.posicionTipo === 'piso' || hs.posicionTipo === 'muro');
                  const distFactor = (!isTransform && hs.escalaZoom !== false) ? 15 : undefined;

                  const wrapperStyle = {
                    opacity: hs.opacidad ?? 1,
                    transform: isTransform ? undefined : `scale(${hs.escala ?? 1.0}) rotateZ(${hs.inclinacion ?? 0}deg) rotateX(${hs.rotacion ?? 0}deg)`,
                    filter: shadowFilter
                  };

                  return (
                    <HotspotGroup
                      key={index}
                      posicion={hs.posicion}
                      posicionTipo={hs.posicionTipo}
                      inclinacion={hs.inclinacion}
                      rotacion={hs.rotacion}
                      escalaZoom={hs.escalaZoom}
                      escala={hs.escala}
                    >
                      <Html 
                        position={[0, 0, 0]}
                        center 
                        distanceFactor={distFactor}
                        transform={isTransform}
                        zIndexRange={[50, 0]}
                        style={{ pointerEvents: hs.fijo ? 'none' : 'auto' }}
                      >
                        <div 
                          onPointerDown={(e) => {
                            if (hs.fijo) return;
                            e.stopPropagation();
                            setActiveHotspotIndex(index);
                            setActiveTab('elementos');
                            setHoveredLoteIndex(hoveredLoteIndex === index ? null : index);
                            isDraggingHotspot.current = true;
                            dragIndex.current = index;
                            dragStartClient.current = { x: e.clientX, y: e.clientY, moved: false };
                            setIsDragging(true);
                          }}
                          onMouseEnter={() => { if (!hs.fijo) setHoveredLoteIndex(index); }}
                          onMouseLeave={() => { if (!hs.fijo) setHoveredLoteIndex(null); }}
                          onContextMenu={(e) => { if (!hs.fijo) handleContextMenu(e, index); }}
                          onDoubleClick={(e) => {
                            if (hs.fijo) return;
                            e.stopPropagation();
                            if (itemTipo === 'hotspot') {
                              if (hs.destino && hs.destino !== '_self') {
                                setActiveSceneKey(hs.destino);
                                setActiveHotspotIndex(null);
                              }
                            }
                          }}
                          className={`group flex items-center justify-center select-none ${
                            hs.fijo ? 'pointer-events-none' : 'pointer-events-auto cursor-grab active:cursor-grabbing'
                          }`}
                          style={{ ...wrapperStyle, pointerEvents: hs.fijo ? 'none' : 'auto' }}
                        >
                          {itemTipo === 'hotspot' && (
                            <>
                              <div 
                                className="absolute inline-flex h-10 w-10 rounded-full animate-ping"
                                style={{ 
                                  backgroundColor: hs.fondoTransparente ? 'transparent' : (hs.color ? `${hs.color}33` : 'rgba(245, 158, 11, 0.2)'),
                                  border: hs.fondoTransparente ? 'none' : `1px solid ${hs.color || '#f59e0b'}` 
                                }}
                              ></div>
                              <div 
                                className="relative flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-white shadow-lg"
                                style={{
                                  background: hs.color 
                                    ? `linear-gradient(to top right, ${hs.color}, ${hs.color}dd)` 
                                    : 'linear-gradient(to top right, #f59e0b, #d97706)',
                                  boxShadow: `0 0 15px ${hs.color || '#f59e0b'}`
                                }}
                              >
                                {(() => {
                                  const IconComponent = IconMap[hs.icono] || ChevronRight;
                                  return <IconComponent className="w-4 h-4" />;
                                })()}
                              </div>
                              <div 
                                className="absolute bottom-10 border border-white/10 px-2.5 py-1.5 rounded-xl font-medium shadow-2xl z-50 pointer-events-none"
                                style={{
                                  color: hs.colorTexto || '#ffffff',
                                  backgroundColor: hs.fondoTransparente ? 'transparent' : (hs.colorFondo || 'rgba(15, 23, 42, 0.9)'),
                                  borderColor: hs.fondoTransparente ? 'transparent' : 'rgba(255, 255, 255, 0.1)',
                                  fontSize: `${hs.fontSize || 10}px`,
                                  whiteSpace: 'pre-line',
                                  textAlign: 'center',
                                  backdropFilter: hs.fondoTransparente ? 'none' : 'blur(4px)',
                                  width: 'max-content',
                                  fontWeight: hs.negrita ? 'bold' : 'normal',
                                  fontStyle: hs.cursiva ? 'italic' : 'normal',
                                  fontFamily: hs.fuente ? `'${hs.fuente}', sans-serif` : "'Montserrat', sans-serif"
                                }}
                              >
                                <span>{hs.texto || (hs.destino === '_self' ? 'Información' : `👉 ${scenes[hs.destino]?.nombre || hs.destino}`)}</span>
                              </div>
                            </>
                          )}

                          {itemTipo === 'texto' && (
                            <div 
                              style={{ 
                                color: hs.colorTexto || '#ffffff',
                                backgroundColor: hs.fondoTransparente ? 'transparent' : (hs.colorFondo || 'rgba(15, 23, 42, 0.85)'),
                                boxShadow: (!hs.fondoTransparente && hs.sombra) ? '0 12px 24px rgba(0,0,0,0.5)' : 'none',
                                transform: isTransform ? `scale(${hs.escala ?? 1.0})` : undefined,
                                fontSize: `${hs.fontSize || 14}px`,
                                whiteSpace: 'pre-line',
                                textAlign: 'center',
                                width: 'max-content',
                                fontWeight: hs.negrita !== false ? 'bold' : 'normal',
                                fontStyle: hs.cursiva ? 'italic' : 'normal',
                                fontFamily: hs.fuente ? `'${hs.fuente}', sans-serif` : "'Montserrat', sans-serif",
                                textShadow: (() => {
                                  const shadows = [];
                                  const vol = Number(hs.volumen3D) || (isTransform ? 4 : 0);
                                  const stroke = Number(hs.strokeGrosor) || (isTransform ? 1 : 0);
                                  const sColor = hs.colorStroke || '#000000';
                                  const cCanto = hs.colorCanto || '#020617';
                                  const angleDeg = Number(hs.direccion3D ?? 45);
                                  const angleRad = (angleDeg * Math.PI) / 180;
                                  const cosA = Math.cos(angleRad);
                                  const sinA = Math.sin(angleRad);

                                  if (stroke > 0) {
                                    for (let x = -stroke; x <= stroke; x++) {
                                      for (let y = -stroke; y <= stroke; y++) {
                                        if (x !== 0 || y !== 0) shadows.push(`${x}px ${y}px 0 ${sColor}`);
                                      }
                                    }
                                  }
                                  if (vol > 0) {
                                    for (let i = 1; i <= vol; i++) {
                                      const offsetX = (i * cosA).toFixed(2);
                                      const offsetY = (i * sinA).toFixed(2);
                                      shadows.push(`${offsetX}px ${offsetY}px 0 ${cCanto}`);
                                    }
                                  }
                                  if (hs.sombra) {
                                    const offset = vol > 0 ? vol + 3 : 4;
                                    const shadowX = (offset * cosA).toFixed(2);
                                    const shadowY = (offset * sinA).toFixed(2);
                                    const blurRadius = (offset * 1.5).toFixed(1);
                                    shadows.push(`${shadowX}px ${shadowY}px ${blurRadius}px rgba(0, 0, 0, 0.75)`);
                                  }
                                  return shadows.length > 0 ? shadows.join(', ') : 'none';
                                })(),
                                letterSpacing: (hs.volumen3D > 0 || isTransform) ? '0.05em' : 'normal'
                              }}
                              className={`flex items-center justify-center gap-2 select-none ${
                                hs.fondoTransparente 
                                  ? 'p-1' 
                                  : 'px-4 py-2.5 rounded-2xl border border-white/10 backdrop-blur-md'
                              }`}
                            >
                              {!hs.fondoTransparente && <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse shrink-0"></span>}
                              <span className="inline-block">{hs.texto}</span>
                            </div>
                          )}

                          {itemTipo === 'imagen' && (
                            <div 
                              style={{ 
                                width: `${hs.ancho || 200}px`,
                                height: `${hs.alto || 150}px`,
                                boxShadow: hs.sombra ? '0 15px 30px rgba(0,0,0,0.55)' : 'none',
                                transform: isTransform ? `scale(${hs.escala ?? 1.0})` : undefined,
                                backgroundColor: hs.fondoTransparente ? 'transparent' : 'rgb(2, 6, 23)'
                              }}
                              className="rounded-2xl overflow-hidden border border-white/15 flex flex-col"
                            >
                              {hs.url ? (
                                <img src={hs.url ? (hs.url.startsWith('http') || hs.url.startsWith('data:') ? hs.url : `${import.meta.env.BASE_URL.replace(/\/$/, "")}${hs.url}`) : ''} alt="Vista" className="w-full h-full object-cover pointer-events-none" />

                              ) : (
                                <div className="w-full h-full flex flex-col items-center justify-center text-[10px] text-gray-500 p-4 text-center">
                                  <span>Sin imagen</span>
                                </div>
                              )}
                            </div>
                          )}

                          {itemTipo === 'lote' && (
                            <div 
                              style={{ 
                                scale: hs.escala ?? 1.0,
                                transform: isTransform ? `scale(${hs.escala ?? 1.0})` : undefined,
                              }}
                              className="group relative flex items-center justify-center"
                            >
                              {/* Anillo exterior premium con degrandado */}
                              <div
                                className="absolute h-10 w-10 rounded-full border backdrop-blur-sm bg-black/10 border-white/40"
                              ></div>

                              {/* Botón interactivo central con el color de su estado */}
                              <div
                                className="relative flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-white font-black text-xs shadow-lg font-sans"
                                style={{
                                  background: hs.color || '#22c55e',
                                  boxShadow: `0 0 15px ${hs.color || '#22c55e'}`
                                }}
                              >
                                {hs.lote || '1'}
                              </div>

                              {/* Etiqueta de texto (Tooltip) */}
                              <div
                                className={`absolute bottom-10 border border-white/10 px-2.5 py-1.5 rounded-xl shadow-2xl z-50 pointer-events-none transition-all duration-300 origin-bottom bg-slate-900/90 text-white font-mono text-[9px] w-max text-center backdrop-blur-sm ${
                                  hoveredLoteIndex === index ? 'scale-100 opacity-100' : 'scale-0 opacity-0'
                                }`}
                              >
                                <strong>Mz {hs.manzana || 'A'} - Lote {hs.lote || '1'}</strong>
                                <span className="block text-[8px] mt-0.5" style={{ color: hs.color }}>
                                  ● {hs.estado || 'Disponible'}
                                </span>
                                {hs.precio && <span className="block text-[8px] text-gray-300 mt-0.5">{formatPrecio(hs.precio)}</span>}
                                {hs.area && <span className="block text-[8px] text-gray-400 mt-0.5">{formatArea(hs.area)}</span>}
                              </div>
                            </div>
                          )}

                          {itemTipo === 'manzana' && (
                            <div 
                              style={{ 
                                color: hs.colorTexto || '#ffffff',
                                backgroundColor: hs.colorFondo || '#3b82f6',
                                boxShadow: hs.sombra ? '0 10px 20px rgba(0,0,0,0.45)' : 'none',
                                transform: isTransform ? `scale(${hs.escala ?? 1.0})` : undefined,
                                fontSize: `${hs.fontSize || 13}px`,
                                fontWeight: hs.negrita !== false ? 'bold' : 'normal',
                                fontStyle: hs.cursiva ? 'italic' : 'normal',
                                opacity: hs.opacidad ?? 1.0,
                                scale: hs.escala ?? 1.0,
                                fontFamily: hs.fuente ? `'${hs.fuente}', sans-serif` : "'Montserrat', sans-serif"
                              }}
                              className="px-3.5 py-1.5 rounded-full border border-white/20 backdrop-blur-sm flex items-center justify-center font-bold tracking-wide uppercase w-max select-none pointer-events-auto"
                            >
                              <span>{hs.texto || 'MZ'}</span>
                            </div>
                          )}
                        </div>
                      </Html>
                    </HotspotGroup>
                  );
                })}
              </Suspense>
 
              <OrbitControls 
                ref={orbitRef}
                enableZoom={false}
                enablePan={false}
                rotateSpeed={-0.45}
                enableDamping={false}
                enabled={!isDragging}
              />
              <FovZoomController zoomFov={zoomFov} setZoomFov={setZoomFov} />
              <CameraRefAssigner cameraRef={cameraRef} />
              <HeadingController heading={activeScene.heading} activeSceneKey={activeSceneKey} controlsRef={orbitRef} />
              <CompassController controlsRef={orbitRef} compassRef={compassRef} northOffset={activeScene.northOffset || 0} />
            </Canvas>
            </CanvasErrorBoundary>

            {/* Menú Contextual (Clic derecho) */}
            {contextMenu && (
              <div 
                className="absolute bg-slate-900 border border-white/10 p-2 rounded-2xl shadow-2xl w-48 z-[999] flex flex-col gap-1 text-xs"
                style={{ top: contextMenu.y - 65, left: contextMenu.x }}
                onClick={(e) => e.stopPropagation()}
              >
                <button 
                  onClick={() => handleToggleLock(contextMenu.index)}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/5 text-left w-full transition-colors cursor-pointer text-gray-300 font-semibold"
                >
                  {activeScene.hotspots[contextMenu.index]?.fijo ? (
                    <>
                      <Unlock className="w-3.5 h-3.5 text-green-400" />
                      <span>Desbloquear</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 text-amber-400" />
                      <span>Fijar posición</span>
                    </>
                  )}
                </button>

                {(!activeScene.hotspots[contextMenu.index]?.tipo || activeScene.hotspots[contextMenu.index]?.tipo === 'hotspot') && (
                  <>
                    <div className="px-3 py-2 flex flex-col gap-1 border-t border-white/5">
                      <span className="text-[9px] text-gray-500 uppercase tracking-widest font-bold">Cambiar Icono</span>
                      <div className="grid grid-cols-4 gap-1 mt-1">
                        {Object.keys(IconMap).slice(0, 8).map((iconName) => {
                          const IconComp = IconMap[iconName];
                          const isSelected = activeScene.hotspots[contextMenu.index]?.icono === iconName || (!activeScene.hotspots[contextMenu.index]?.icono && iconName === 'ArrowRight');
                          return (
                            <button
                              key={iconName}
                              onClick={() => {
                                const newHotspots = [...activeScene.hotspots];
                                newHotspots[contextMenu.index].icono = iconName;
                                const updated = {
                                  ...scenes,
                                  [activeSceneKey]: {
                                    ...activeScene,
                                    hotspots: newHotspots
                                  }
                                };
                                saveToLocal(updated);
                              }}
                              className={`p-1 rounded flex items-center justify-center border transition-all ${
                                isSelected ? 'bg-amber-500/20 border-amber-400 text-amber-400' : 'bg-slate-950 border-white/5 text-gray-400 hover:text-white'
                              }`}
                              title={iconName}
                            >
                              <IconComp className="w-3.5 h-3.5" />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="px-3 py-2 flex flex-col gap-1 border-t border-white/5">
                      <span className="text-[9px] text-gray-500 uppercase tracking-widest font-bold">Color del Icono</span>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <input
                          type="color"
                          value={activeScene.hotspots[contextMenu.index]?.color || '#f59e0b'}
                          onChange={(e) => {
                            const newHotspots = [...activeScene.hotspots];
                            newHotspots[contextMenu.index].color = e.target.value;
                            const updated = {
                              ...scenes,
                              [activeSceneKey]: {
                                ...activeScene,
                                hotspots: newHotspots
                              }
                            };
                            saveToLocal(updated);
                          }}
                          className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                        />
                        <span className="text-[10px] font-mono text-gray-300">{activeScene.hotspots[contextMenu.index]?.color || '#f59e0b'}</span>
                      </div>
                    </div>
                  </>
                )}

                <div className="px-3 py-2 flex flex-col gap-1 border-t border-white/5">
                  <span className="text-[9px] text-gray-500 uppercase tracking-widest font-bold">Transparencia</span>
                  <input 
                    type="range"
                    min="0.1"
                    max="1.0"
                    step="0.1"
                    value={activeScene.hotspots[contextMenu.index]?.opacidad ?? 1.0}
                    onChange={(e) => handleOpacityChange(contextMenu.index, e.target.value)}
                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
                  />
                </div>

                <div className="px-3 py-2 flex flex-col gap-1 border-t border-b border-white/5">
                  <span className="text-[9px] text-gray-500 uppercase tracking-widest font-bold">Escala ({Math.round((activeScene.hotspots[contextMenu.index]?.escala ?? 1.0) * 100)}%)</span>
                  <input 
                    type="range"
                    min="0.2"
                    max="5.0"
                    step="0.1"
                    value={activeScene.hotspots[contextMenu.index]?.escala ?? 1.0}
                    onChange={(e) => handleScaleChange(contextMenu.index, e.target.value)}
                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
                  />
                </div>

                <button 
                  onClick={() => handleDeleteHotspot(contextMenu.index)}
                  className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-red-500/10 text-left w-full transition-colors cursor-pointer text-red-400 font-semibold"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Eliminar Elemento</span>
                </button>
              </div>
            )}

            {/* Botón flotante de Brújula (Norte Magnético) */}
            <div className="absolute top-4 right-4 z-20 pointer-events-auto">
              <button
                onClick={() => {
                  if (!orbitRef.current) return;
                  const controls = orbitRef.current;
                  const camera = controls.object;
                  if (camera) {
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
                }}
                className="group p-2.5 rounded-xl glass-panel border border-white/10 text-gray-400 hover:text-white hover:bg-white/5 transition-all duration-200 cursor-pointer shadow-lg flex items-center justify-center relative bg-slate-950/40"
                title="Norte Magnético. Clic para orientar al Norte"
              >
                <div className="w-6 h-6 rounded-full border border-white/25 flex items-center justify-center relative bg-slate-950/40">
                  <span className="absolute top-[-2.5px] text-[7.5px] font-bold text-red-500 font-mono tracking-tighter">N</span>
                  <div 
                    ref={compassRef} 
                    className="w-full h-full flex items-center justify-center"
                    style={{ transform: `rotate(${(activeScene.northOffset || 0)}deg)` }}
                  >
                    <svg width="8" height="18" viewBox="0 0 8 18" fill="none" className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]">
                      <path d="M4 1L7 9H1L4 1Z" fill="#ef4444" />
                      <path d="M4 17L1 9H7L4 17Z" fill="#cbd5e1" />
                    </svg>
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Galería Inferior del Recorrido (Siempre visible en la parte inferior) */}
          <div className="bg-slate-900 border-t border-white/10 px-4 py-2.5 flex flex-col gap-2 z-20 select-none shrink-0">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Recorrido de Imágenes del Proyecto</span>
              <button 
                onClick={() => {
                  setImageSelectorMode('tour');
                  setImageSelectorOpen(true);
                }}
                className="flex items-center gap-1.5 text-[10px] text-amber-400 hover:text-amber-300 font-bold uppercase tracking-wider bg-transparent border-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar Imagen 360</span>
              </button>
            </div>
            
            <div className="flex gap-3 overflow-x-auto pb-1 px-1 scrollbar-thin scrollbar-thumb-white/10">
              {Object.keys(scenes).map((sceneKey) => {
                const sc = scenes[sceneKey];
                const isActive = activeSceneKey === sceneKey;
                return (
                  <div 
                    key={`gallery-scene-${sceneKey}`}
                    onClick={() => {
                      setActiveSceneKey(sceneKey);
                      setActiveHotspotIndex(null);
                    }}
                    onContextMenu={(e) => handleGalleryContextMenu(e, sceneKey)}
                    draggable
                    onDragStart={(e) => handleDragStart(e, sceneKey)}
                    onDragOver={handleDragOver}
                    onDrop={(e) => handleDrop(e, sceneKey)}
                    className="flex flex-col items-center gap-1.5 cursor-grab active:cursor-grabbing min-w-[125px] group select-none"
                  >
                    <div className={`w-full h-14 rounded-xl bg-cover bg-center border-2 transition-all relative overflow-hidden ${
                      isActive 
                        ? 'border-amber-400 scale-[1.02] shadow-[0_0_12px_rgba(245,158,11,0.4)]' 
                        : 'border-white/10 hover:border-white/30'
                    }`} style={{ backgroundImage: `url(${sc.imagen ? (sc.imagen.startsWith('http') || sc.imagen.startsWith('data:') ? sc.imagen : `${import.meta.env.BASE_URL.replace(/\/$/, "")}${sc.imagen}`) : ''})` }}>

                      <div className="absolute inset-0 bg-black/40 group-hover:bg-black/20 transition-colors" />
                      
                      {/* Botón directo de eliminar escena en la esquina de la miniatura */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteScene(sceneKey);
                        }}
                        className="absolute top-1 right-1 p-1 rounded-md bg-black/70 hover:bg-red-500 text-gray-300 hover:text-white transition-all opacity-0 group-hover:opacity-100 z-10 cursor-pointer shadow-md"
                        title="Eliminar esta fotografía 360"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                    <span className={`text-[9px] font-bold truncate max-w-full text-center tracking-wide uppercase ${
                      isActive ? 'text-amber-400' : 'text-gray-400 group-hover:text-white'
                    }`}>
                      {sc.nombre}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Menú Contextual de la Galería */}
          {galleryContextMenu && (
            <div 
              className="fixed bg-slate-900 border border-white/10 p-2 rounded-2xl shadow-2xl w-44 z-[999] flex flex-col gap-1 text-xs"
              style={{ top: galleryContextMenu.y - 75, left: galleryContextMenu.x }}
              onClick={(e) => e.stopPropagation()}
            >
              <button 
                onClick={() => {
                  handleRenameScene(galleryContextMenu.sceneKey);
                  setGalleryContextMenu(null);
                }}
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/5 text-left w-full transition-colors cursor-pointer text-gray-300 font-semibold"
              >
                <Type className="w-3.5 h-3.5 text-amber-400" />
                <span>Renombrar Imagen</span>
              </button>

              <button 
                onClick={() => handleDeleteScene(galleryContextMenu.sceneKey)}
                className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-red-500/10 text-left w-full transition-colors cursor-pointer text-red-400 font-semibold border-t border-white/5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Eliminar Imagen</span>
              </button>
            </div>
          )}

        </div>

        {/* Panel Lateral con Navegación por Pestañas (Derecha, Ancho fijo y 100% visible) */}
        <div className="w-[310px] xl:w-[340px] shrink-0 h-full max-h-full bg-slate-950 border-l border-white/10 flex flex-col z-20 shadow-2xl min-h-0">
          
          {/* Navegación por Pestañas */}
          <div className="flex border-b border-white/10 text-[9px] uppercase font-bold tracking-wider select-none shrink-0 bg-slate-900/60">
            <button
              onClick={() => setActiveTab('añadir')}
              className={`flex-1 py-2.5 px-1 text-center transition-all border-b-2 font-mono ${
                activeTab === 'añadir'
                  ? 'border-amber-400 text-amber-400 bg-white/5'
                  : 'border-transparent text-gray-400 hover:text-white hover:bg-white/5'
              }`}
            >
              ➕ Añadir
            </button>
            <button
              onClick={() => setActiveTab('elementos')}
              className={`flex-1 py-2.5 px-1 text-center transition-all border-b-2 font-mono ${
                activeTab === 'elementos'
                  ? 'border-amber-400 text-amber-400 bg-white/5'
                  : 'border-transparent text-gray-400 hover:text-white hover:bg-white/5'
              }`}
            >
              ✏️ Puntos
            </button>
            <button
              onClick={() => setActiveTab('filtros')}
              className={`flex-1 py-2.5 px-1 text-center transition-all border-b-2 font-mono ${
                activeTab === 'filtros'
                  ? 'border-amber-400 text-amber-400 bg-white/5'
                  : 'border-transparent text-gray-400 hover:text-white hover:bg-white/5'
              }`}
            >
              🎨 Filtros
            </button>
            <button
              onClick={() => setActiveTab('ajustes')}
              className={`flex-1 py-2.5 px-1 text-center transition-all border-b-2 font-mono ${
                activeTab === 'ajustes'
                  ? 'border-amber-400 text-amber-400 bg-white/5'
                  : 'border-transparent text-gray-400 hover:text-white hover:bg-white/5'
              }`}
            >
              ⚙️ Ajustes
            </button>
          </div>

          {/* Contenido de la Pestaña Activa con scroll suave */}
          <div 
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 space-y-4 scrollbar-thin scrollbar-thumb-amber-500/30 hover:scrollbar-thumb-amber-500/50"
            onWheel={(e) => e.stopPropagation()}
          >
            
            {/* Pestaña: FILTROS Y CALIBRACIÓN DE IMAGEN */}
            {activeTab === 'filtros' && (
              <div className="space-y-4 animate-fade-in">
                {/* Cabecera con nombre de la imagen activa */}
                <div className="p-3.5 bg-slate-900/80 border border-white/10 rounded-2xl flex items-center justify-between">
                  <div className="min-w-0 pr-2">
                    <span className="text-[9px] font-bold text-amber-400 uppercase tracking-widest block">Calibrando Escena</span>
                    <h4 className="text-white font-bold text-xs truncate mt-0.5" title={activeScene.nombre || activeSceneKey}>
                      {activeScene.nombre || activeSceneKey}
                    </h4>
                  </div>
                  <button
                    onClick={() => {
                      const updated = {
                        ...scenes,
                        [activeSceneKey]: {
                          ...activeScene,
                          filtro: 'normal',
                          colorSettings: {
                            preset: 'original',
                            brillo: 100,
                            contraste: 100,
                            saturacion: 100,
                            temperatura: 0
                          }
                        }
                      };
                      saveToLocal(updated);
                    }}
                    className="text-[9px] text-gray-400 hover:text-white bg-slate-950 px-2.5 py-1 rounded-xl border border-white/10 transition-colors font-medium cursor-pointer shrink-0"
                    title="Restablecer valores a los colores originales del archivo"
                  >
                    Restablecer
                  </button>
                </div>

                {/* Presets 1-Clic Inmobiliarios */}
                <div className="space-y-2 p-3.5 bg-slate-900/50 border border-white/5 rounded-2xl">
                  <span className="text-[10px] font-bold text-gray-300 uppercase tracking-wider block flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    Presets Profesionales (1-Clic)
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'normal', label: '🌿 Original', desc: 'Fiel a la foto' },
                      { id: 'interior_luminoso', label: '💡 Interior Luz', desc: '+Luz y sombras' },
                      { id: 'drone_cielo_azul', label: '🚁 Drone Cielo', desc: '+Cielo y nitidez' },
                      { id: 'atardecer_dorado', label: '🌅 Atardecer', desc: 'Tono dorado cálido' },
                      { id: 'hdr_arquitectura', label: '🏛️ HDR Pro', desc: 'Contraste dinámico' },
                      { id: 'blanco_negro', label: '🖤 B&N Elegante', desc: 'Monocromo fino' }
                    ].map((preset) => {
                      const currentPreset = activeScene.colorSettings?.preset || activeScene.filtro || 'normal';
                      const isSelected = currentPreset === preset.id || (preset.id === 'interior_luminoso' && currentPreset === 'bright') || (preset.id === 'drone_cielo_azul' && currentPreset === 'vivid') || (preset.id === 'atardecer_dorado' && currentPreset === 'warm') || (preset.id === 'hdr_arquitectura' && currentPreset === 'hdr') || (preset.id === 'blanco_negro' && currentPreset === 'grayscale');
                      
                      return (
                        <button
                          key={preset.id}
                          onClick={() => {
                            const currentSettings = activeScene.colorSettings || {};
                            const updated = {
                              ...scenes,
                              [activeSceneKey]: {
                                ...activeScene,
                                filtro: preset.id,
                                colorSettings: {
                                  ...currentSettings,
                                  preset: preset.id
                                }
                              }
                            };
                            saveToLocal(updated);
                          }}
                          className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-amber-500/20 border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.25)]'
                              : 'bg-slate-950/80 border-white/5 hover:border-white/20 hover:bg-slate-900'
                          }`}
                        >
                          <span className={`text-[10px] font-bold block ${isSelected ? 'text-amber-400' : 'text-gray-200'}`}>
                            {preset.label}
                          </span>
                          <span className="text-[8px] text-gray-500 block mt-0.5 truncate">
                            {preset.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Sliders Manuales de Precisión */}
                <div className="space-y-3.5 p-3.5 bg-slate-900/50 border border-white/5 rounded-2xl">
                  <span className="text-[10px] font-bold text-gray-300 uppercase tracking-wider block">
                    Calibración Manual Fina
                  </span>

                  {/* Brillo */}
                  <div className="space-y-1">
                    <div className="flex justify-between items-center text-[9px] font-bold text-gray-400">
                      <span>☀️ Brillo / Exposición</span>
                      <span className="font-mono text-white">{(activeScene.colorSettings?.brillo ?? 100)}%</span>
                    </div>
                    <input 
                      type="range"
                      min="50"
                      max="160"
                      step="1"
                      value={activeScene.colorSettings?.brillo ?? 100}
                      onChange={(e) => {
                        const val = parseInt(e.target.value);
                        const currentSettings = activeScene.colorSettings || { preset: activeScene.filtro || 'normal' };
                        const updated = {
                          ...scenes,
                          [activeSceneKey]: {
                            ...activeScene,
                            colorSettings: {
                              ...currentSettings,
                              brillo: val
                            }
                          }
                        };
                        saveToLocal(updated);
                      }}
                      className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                    />
                  </div>

                  {/* Contraste */}
                  <div className="space-y-1">
                    <div className="flex justify-between items-center text-[9px] font-bold text-gray-400">
                      <span>🌓 Contraste</span>
                      <span className="font-mono text-white">{(activeScene.colorSettings?.contraste ?? 100)}%</span>
                    </div>
                    <input 
                      type="range"
                      min="50"
                      max="160"
                      step="1"
                      value={activeScene.colorSettings?.contraste ?? 100}
                      onChange={(e) => {
                        const val = parseInt(e.target.value);
                        const currentSettings = activeScene.colorSettings || { preset: activeScene.filtro || 'normal' };
                        const updated = {
                          ...scenes,
                          [activeSceneKey]: {
                            ...activeScene,
                            colorSettings: {
                              ...currentSettings,
                              contraste: val
                            }
                          }
                        };
                        saveToLocal(updated);
                      }}
                      className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                    />
                  </div>

                  {/* Saturación */}
                  <div className="space-y-1">
                    <div className="flex justify-between items-center text-[9px] font-bold text-gray-400">
                      <span>🎨 Saturación de Color</span>
                      <span className="font-mono text-white">{(activeScene.colorSettings?.saturacion ?? 100)}%</span>
                    </div>
                    <input 
                      type="range"
                      min="0"
                      max="200"
                      step="1"
                      value={activeScene.colorSettings?.saturacion ?? 100}
                      onChange={(e) => {
                        const val = parseInt(e.target.value);
                        const currentSettings = activeScene.colorSettings || { preset: activeScene.filtro || 'normal' };
                        const updated = {
                          ...scenes,
                          [activeSceneKey]: {
                            ...activeScene,
                            colorSettings: {
                              ...currentSettings,
                              saturacion: val
                            }
                          }
                        };
                        saveToLocal(updated);
                      }}
                      className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                    />
                  </div>

                  {/* Temperatura (Cálido / Frío) */}
                  <div className="space-y-1">
                    <div className="flex justify-between items-center text-[9px] font-bold text-gray-400">
                      <span>🌡️ Temperatura (Frío / Cálido)</span>
                      <span className="font-mono text-white">
                        {(activeScene.colorSettings?.temperatura ?? 0) > 0 ? `+${activeScene.colorSettings?.temperatura}° Cálido` : (activeScene.colorSettings?.temperatura ?? 0) < 0 ? `${activeScene.colorSettings?.temperatura}° Frío` : 'Neutro'}
                      </span>
                    </div>
                    <input 
                      type="range"
                      min="-50"
                      max="50"
                      step="1"
                      value={activeScene.colorSettings?.temperatura ?? 0}
                      onChange={(e) => {
                        const val = parseInt(e.target.value);
                        const currentSettings = activeScene.colorSettings || { preset: activeScene.filtro || 'normal' };
                        const updated = {
                          ...scenes,
                          [activeSceneKey]: {
                            ...activeScene,
                            colorSettings: {
                              ...currentSettings,
                              temperatura: val
                            }
                          }
                        };
                        saveToLocal(updated);
                      }}
                      className="w-full h-1 bg-gradient-to-r from-blue-500 via-gray-700 to-amber-500 rounded-lg appearance-none cursor-pointer accent-amber-400"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Pestaña: AJUSTES */}
            {activeTab === 'ajustes' && (
              <div className="space-y-5 animate-fade-in">
                {/* Nombre de la Estancia Activa */}
                <div className="space-y-1.5 p-3.5 bg-slate-900/50 border border-white/5 rounded-2xl">
                  <label className="text-[10px] font-bold text-amber-400 uppercase tracking-widest block">Nombre de la Imagen</label>
                  <input
                    type="text"
                    value={activeScene.nombre || ''}
                    onChange={(e) => {
                      const updated = {
                        ...scenes,
                        [activeSceneKey]: {
                          ...activeScene,
                          nombre: e.target.value
                        }
                      };
                      saveToLocal(updated);
                    }}
                    className="w-full bg-slate-950 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold"
                    placeholder="ej: Sala Principal, Entrada"
                  />
                </div>

                {/* ID del Proyecto / Carpeta */}
                <div className="space-y-1.5 p-3.5 bg-slate-900/50 border border-white/5 rounded-2xl">
                  <label className="text-[10px] font-bold text-amber-400 uppercase tracking-widest block">Proyecto ID (Carpeta)</label>
                  <input
                    type="text"
                    value={tourId}
                    onChange={(e) => setTourId(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
                    className="w-full bg-slate-950 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-amber-400 font-mono font-semibold"
                    placeholder="ej: home, residencial_las_lomas"
                  />
                  <p className="text-[9px] text-gray-500 italic mt-1.5 leading-relaxed">
                    Las fotos 360 se guardarán en `public/tour/[Proyecto ID]/` y la configuración en `src/data/tours/[Proyecto ID].json`.
                  </p>
                </div>

                {/* Zoom de Visualización Slider */}
                <div className="space-y-2 pt-1.5 border-t border-white/5">
                  <div className="flex justify-between items-center text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                    <span>Zoom de Cámara (FOV)</span>
                    <span className="font-mono text-white">{zoomFov}°</span>
                  </div>
                  <input 
                    type="range"
                    min="5"
                    max="150"
                    value={zoomFov}
                    onChange={(e) => setZoomFov(parseInt(e.target.value))}
                    className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                  />
                </div>

                {/* Vista Inicial (Heading) */}
                <div className="space-y-3 p-3 bg-slate-900/50 border border-white/5 rounded-2xl">
                  <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block">Vista Inicial</span>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5 bg-slate-900 border border-white/10 px-2.5 py-2 rounded-xl flex-1">
                      <span className="text-[9px] font-mono text-gray-500">Lat (X)</span>
                      <input 
                        type="number" 
                        value={activeScene.heading?.x || 0}
                        onChange={(e) => handleManualHeadingChange('x', e.target.value)}
                        className="w-full bg-transparent text-xs text-white border-none outline-none font-mono"
                      />
                      <span className="text-[9px] text-gray-500">°</span>
                    </div>
                    <div className="flex items-center gap-1.5 bg-slate-900 border border-white/10 px-2.5 py-2 rounded-xl flex-1">
                      <span className="text-[9px] font-mono text-gray-500">Lon (Y)</span>
                      <input 
                        type="number" 
                        value={activeScene.heading?.y || 0}
                        onChange={(e) => handleManualHeadingChange('y', e.target.value)}
                        className="w-full bg-transparent text-xs text-white border-none outline-none font-mono"
                      />
                      <span className="text-[9px] text-gray-500">°</span>
                    </div>
                  </div>
                  <button 
                    onClick={handleCaptureHeading}
                    className={`w-full font-bold text-[10px] py-2.5 rounded-xl uppercase tracking-wider transition-colors cursor-pointer text-center block ${
                      isHeadingSavedFeedback 
                        ? 'bg-green-500 text-slate-950 border border-green-400 shadow-[0_0_15px_rgba(34,197,94,0.3)] animate-pulse'
                        : 'bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-400'
                    }`}
                  >
                    {isHeadingSavedFeedback ? "✓ ¡Vista Guardada!" : "Capturar Vista Actual"}
                  </button>
                </div>

                {/* Norte Magnético (Brújula) */}
                <div className="space-y-3 p-3 bg-slate-900/50 border border-white/5 rounded-2xl">
                  <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block">Norte Magnético</span>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5 bg-slate-900 border border-white/10 px-2.5 py-2 rounded-xl flex-1">
                      <span className="text-[9px] font-mono text-gray-500">Ángulo (Z)</span>
                      <input 
                        type="number" 
                        value={activeScene.northOffset || 0}
                        onChange={(e) => handleManualNorthChange(e.target.value)}
                        className="w-full bg-transparent text-xs text-white border-none outline-none font-mono"
                        min="0"
                        max="359"
                      />
                      <span className="text-[9px] text-gray-500">°</span>
                    </div>
                  </div>
                  <button 
                    onClick={handleCaptureNorth}
                    className={`w-full font-bold text-[10px] py-2.5 rounded-xl uppercase tracking-wider transition-colors cursor-pointer text-center block ${
                      isNorthSavedFeedback 
                        ? 'bg-green-500 text-slate-950 border border-green-400 shadow-[0_0_15px_rgba(34,197,94,0.3)] animate-pulse'
                        : 'bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-400'
                    }`}
                  >
                    {isNorthSavedFeedback ? "✓ ¡Norte Guardado!" : "Establecer Norte Aquí"}
                  </button>
                </div>
              </div>
            )}

            {/* Pestaña: AÑADIR */}
            {activeTab === 'añadir' && (
              <div className="space-y-2.5 animate-fade-in select-none">
                <span className="text-[9.5px] font-bold text-gray-400 uppercase tracking-widest block mb-1">Crear Elemento en Escena</span>
                
                <button
                  onClick={handleAddHotspot}
                  className="w-full flex items-center justify-between p-2.5 bg-slate-900/90 hover:bg-slate-800 border border-white/5 hover:border-amber-500/30 rounded-xl transition-all text-left text-xs cursor-pointer group"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400 group-hover:scale-105 transition-transform">
                      <Plus className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-[11px]">Punto de Conexión</h4>
                      <p className="text-[9px] text-gray-500">Enlace a otra fotografía 360°</p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-gray-500" />
                </button>

                <button
                  onClick={handleAddTextComplement}
                  className="w-full flex items-center justify-between p-2.5 bg-slate-900/90 hover:bg-slate-800 border border-white/5 hover:border-cyan-500/30 rounded-xl transition-all text-left text-xs cursor-pointer group"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400 group-hover:scale-105 transition-transform">
                      <Type className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-[11px]">Nota de Texto</h4>
                      <p className="text-[9px] text-gray-500">Anotación o título flotante 3D</p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-gray-500" />
                </button>

                <button
                  onClick={handleAddImageComplement}
                  className="w-full flex items-center justify-between p-2.5 bg-slate-900/90 hover:bg-slate-800 border border-white/5 hover:border-green-500/30 rounded-xl transition-all text-left text-xs cursor-pointer group"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-green-500/10 text-green-400 group-hover:scale-105 transition-transform">
                      <ImageIcon className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-[11px]">Tarjeta de Imagen</h4>
                      <p className="text-[9px] text-gray-500">Carga una imagen plana descriptiva</p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-gray-500" />
                </button>

                <button
                  onClick={handleAddLote}
                  className="w-full flex items-center justify-between p-2.5 bg-slate-900/90 hover:bg-slate-800 border border-white/5 hover:border-emerald-500/30 rounded-xl transition-all text-left text-xs cursor-pointer group"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 group-hover:scale-105 transition-transform">
                      <Home className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white">Lote de Terreno</h4>
                      <p className="text-[10px] text-gray-500 mt-0.5">Marcador de lote con estado y color</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-gray-500" />
                </button>

                <button
                  onClick={handleAddManzana}
                  className="w-full flex items-center justify-between p-2.5 bg-slate-900/90 hover:bg-slate-850 border border-white/5 hover:border-cyan-500/30 rounded-xl transition-all text-left text-xs cursor-pointer group"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400 group-hover:scale-105 transition-transform">
                      <Layers className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-[11px]">Etiqueta Manzana</h4>
                      <p className="text-[9px] text-gray-500">Color e identificador de manzana</p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-gray-500" />
                </button>

                <button
                  onClick={handleAddPolygon}
                  className="w-full flex items-center justify-between p-2.5 bg-slate-900/90 hover:bg-slate-850 border border-white/5 hover:border-emerald-500/30 rounded-xl transition-all text-left text-xs cursor-pointer group"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 group-hover:scale-105 transition-transform">
                      <Square className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-[11px]">Polígono / Lote 3D</h4>
                      <p className="text-[9px] text-gray-500">Área delimitada y esquinas libres</p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-gray-500" />
                </button>

                <button
                  onClick={handleAddLine}
                  className="w-full flex items-center justify-between p-2.5 bg-slate-900/90 hover:bg-slate-850 border border-white/5 hover:border-blue-500/30 rounded-xl transition-all text-left text-xs cursor-pointer group"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400 group-hover:scale-105 transition-transform">
                      <Spline className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-[11px]">Línea / Tramo</h4>
                      <p className="text-[9px] text-gray-500">Línea de calles o perímetros</p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-gray-500" />
                </button>

                <p className="text-[8.5px] text-gray-500 italic mt-3 leading-relaxed bg-white/5 p-2 rounded-lg border border-white/5">
                  💡 Los elementos nuevos se insertarán en el centro de tu vista. Arrástralos para reubicarlos.
                </p>
              </div>
            )}

            {/* Pestaña: ELEMENTOS */}
            {activeTab === 'elementos' && (
              <div className="space-y-4 animate-fade-in">
                <div className="flex items-center gap-2 pb-2 border-b border-white/5">
                  <Layers className="w-4 h-4 text-amber-400" />
                  <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Ajustes de Elementos</span>
                </div>

                {activeScene.hotspots?.length === 0 ? (
                  <p className="text-gray-600 text-[10px] italic py-6 text-center border border-dashed border-white/5 rounded-2xl">
                    Ningún elemento en esta escena. Ve a la pestaña "Añadir" para crear uno.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {activeScene.hotspots?.map((hs, index) => {
                      const itemTipo = hs.tipo || 'hotspot';

                      if (activeHotspotIndex !== index) {
                        return (
                          <div 
                            key={index}
                            onClick={() => {
                              setActiveHotspotIndex(index);
                              setActiveTab('elementos');
                            }}
                            className="p-3 bg-slate-900/40 border border-white/5 hover:border-white/10 rounded-2xl transition-all cursor-pointer flex justify-between items-center text-xs group"
                          >
                            <div className="flex items-center gap-2">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteHotspot(index);
                                }}
                                className="p-1 rounded-lg text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer mr-0.5"
                                title="Eliminar Elemento"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                              <span className="text-[10px] font-bold font-mono text-amber-400/80">#{index + 1}</span>
                              <span className="font-semibold text-white/90 truncate max-w-[170px] flex items-center gap-1.5">
                                {itemTipo === 'hotspot' && `🔗 Conexión: ${hs.destino}`}
                                {itemTipo === 'texto' && `📝 Texto: ${hs.texto}`}
                                {itemTipo === 'imagen' && `🖼️ Imagen`}
                                {itemTipo === 'lote' && (
                                  <>
                                    <span 
                                      className="w-2 h-2 rounded-full inline-block shrink-0 animate-pulse" 
                                      style={{ backgroundColor: hs.color || '#22c55e' }}
                                    />
                                    <span>🏡 Lote Mz {hs.manzana || 'A'}-{hs.lote || '1'}</span>
                                  </>
                                )}
                                {itemTipo === 'poligono' && (
                                  <>
                                    <span 
                                      className="w-2.5 h-2.5 rounded-sm inline-block shrink-0 border border-white/20" 
                                      style={{ backgroundColor: hs.color || '#22c55e' }}
                                    />
                                    <span>📐 {hs.manzana ? `Mz ${hs.manzana}-${hs.lote || '1'}` : (hs.texto || 'Lote 3D')}</span>
                                  </>
                                )}
                                {itemTipo === 'linea' && (
                                  <>
                                    <span 
                                      className="w-3 h-0.5 inline-block shrink-0 rounded-full" 
                                      style={{ backgroundColor: hs.color || '#f59e0b' }}
                                    />
                                    <span>📏 {hs.texto || 'Línea 3D'}</span>
                                  </>
                                )}
                                {itemTipo === 'manzana' && (
                                  <>
                                    <span 
                                      className="w-2 h-2 rounded-full inline-block shrink-0" 
                                      style={{ backgroundColor: hs.colorFondo || '#3b82f6' }}
                                    />
                                    <span>🏷️ Mz: {hs.texto}</span>
                                  </>
                                )}
                              </span>
                            </div>
                            <ChevronRight className="w-4 h-4 text-gray-500 group-hover:text-amber-400 transition-colors" />
                          </div>
                        );
                      }

                      return (
                        <div 
                          key={index}
                          className="p-3 bg-slate-900 border border-amber-400/40 rounded-2xl transition-all text-white space-y-3"
                        >
                          <div 
                            className="flex justify-between items-center cursor-pointer select-none"
                            onClick={() => setActiveHotspotIndex(null)}
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-bold font-mono text-amber-400">Punto #{index + 1}</span>
                              <span className="text-[9px] bg-white/10 px-1.5 py-0.5 rounded font-bold uppercase tracking-wider text-gray-300">
                                {itemTipo === 'hotspot' && 'Conexión'}
                                {itemTipo === 'texto' && 'Texto'}
                                {itemTipo === 'imagen' && 'Imagen'}
                                {itemTipo === 'lote' && 'Lote Pin'}
                                {itemTipo === 'poligono' && 'Polígono 3D'}
                                {itemTipo === 'linea' && 'Línea 3D'}
                                {itemTipo === 'manzana' && 'Manzana'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => handleFocusHotspot(hs.posicion)}
                                className="p-1 rounded bg-slate-950 border border-white/10 hover:border-amber-400 hover:text-amber-400 text-gray-400 transition-colors cursor-pointer"
                                title="Enfocar en visor 3D"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDuplicateHotspot(index)}
                                className="p-1 rounded bg-slate-950 border border-white/10 hover:border-amber-400 hover:text-amber-400 text-gray-400 transition-colors cursor-pointer"
                                title="Duplicar elemento"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleLock(index)}
                                className="text-[8px] bg-slate-950 border border-white/10 hover:bg-white/5 text-gray-400 px-1.5 py-1 rounded-lg font-mono cursor-pointer"
                              >
                                {hs.fijo ? '🔒 Fijo' : '🔓 Libre'}
                              </button>
                              <div className="cursor-pointer p-0.5 text-amber-400" onClick={() => setActiveHotspotIndex(null)}>
                                <ChevronDown className="w-4 h-4" />
                              </div>
                            </div>
                          </div>

                          <div className="space-y-3 text-xs">
                            {/* Selector de Sub-pestañas */}
                            <div className="flex bg-slate-950 p-1 rounded-xl border border-white/5 gap-1 select-none text-[9px] font-bold uppercase tracking-wider">
                              <button
                                type="button"
                                onClick={() => setActiveHotspotTab('contenido')}
                                className={`flex-1 py-1.5 rounded-lg text-center transition-all cursor-pointer ${
                                  activeHotspotTab === 'contenido'
                                    ? 'bg-amber-500 text-slate-950 shadow-md font-extrabold'
                                    : 'text-gray-400 hover:text-white hover:bg-white/5'
                                }`}
                              >
                                Contenido
                              </button>
                              {(itemTipo === 'hotspot' || itemTipo === 'texto' || itemTipo === 'manzana' || itemTipo === 'linea') && (
                                <button
                                  type="button"
                                  onClick={() => setActiveHotspotTab('estilo')}
                                  className={`flex-1 py-1.5 rounded-lg text-center transition-all cursor-pointer ${
                                    activeHotspotTab === 'estilo'
                                      ? 'bg-amber-500 text-slate-950 shadow-md font-extrabold'
                                      : 'text-gray-400 hover:text-white hover:bg-white/5'
                                  }`}
                                >
                                  Estilo
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setActiveHotspotTab('dimensiones')}
                                className={`flex-1 py-1.5 rounded-lg text-center transition-all cursor-pointer ${
                                  activeHotspotTab === 'dimensiones'
                                    ? 'bg-amber-500 text-slate-950 shadow-md font-extrabold'
                                    : 'text-gray-400 hover:text-white hover:bg-white/5'
                                }`}
                              >
                                Posición & 3D
                              </button>
                            </div>

                            {/* SUB-PESTAÑA 1: CONTENIDO */}
                            {activeHotspotTab === 'contenido' && (
                              <div className="space-y-2.5 animate-fade-in">
                                {itemTipo === 'hotspot' && (
                                  <>
                                    <div className="space-y-1">
                                      <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Texto descriptivo</label>
                                      <textarea 
                                        rows={3}
                                        value={hs.texto} 
                                        onChange={(e) => handleTextChange(index, e.target.value)}
                                        className="w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-medium"
                                      />
                                    </div>

                                    <div className="space-y-1">
                                      <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Estancia Destino</label>
                                      <select 
                                        value={hs.destino}
                                        onChange={(e) => handleTargetChange(index, e.target.value)}
                                        className="w-full bg-slate-950 border border-white/10 rounded-xl px-2 py-1.5 text-xs text-white outline-none focus:border-amber-400 font-semibold"
                                      >
                                        <option value="_self">Ninguno (Solo etiqueta informativa)</option>
                                        {Object.keys(scenes).map((sceneKey) => (
                                          <option key={sceneKey} value={sceneKey}>
                                            {scenes[sceneKey].nombre}
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    <div className="space-y-1">
                                      <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Icono</label>
                                      <select
                                        value={hs.icono || 'ArrowRight'}
                                        onChange={(e) => {
                                          const newHotspots = [...activeScene.hotspots];
                                          newHotspots[index].icono = e.target.value;
                                          const updated = {
                                            ...scenes,
                                            [activeSceneKey]: {
                                              ...activeScene,
                                              hotspots: newHotspots
                                            }
                                          };
                                          saveToLocal(updated);
                                        }}
                                        className="w-full bg-slate-950 border border-white/10 rounded-xl px-2 py-1.5 text-xs text-white outline-none focus:border-amber-400 font-semibold"
                                      >
                                        {Object.keys(IconMap).map((iconKey) => (
                                          <option key={iconKey} value={iconKey}>
                                            {iconKey}
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    <div className="space-y-1">
                                      <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Color del Icono</label>
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="color"
                                          value={hs.color || '#f59e0b'}
                                          onChange={(e) => {
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].color = e.target.value;
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated);
                                          }}
                                          className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer"
                                        />
                                        <span className="text-[10px] font-mono">{hs.color || '#f59e0b'}</span>
                                      </div>
                                    </div>
                                  </>
                                )}

                                {itemTipo === 'texto' && (
                                  <div className="space-y-1">
                                    <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Texto de la nota</label>
                                    <textarea 
                                      rows={3}
                                      value={hs.texto} 
                                      onChange={(e) => handleTextChange(index, e.target.value)}
                                      className="w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-medium"
                                    />
                                  </div>
                                )}

                                {itemTipo === 'imagen' && (
                                  <>
                                    <div className="space-y-2.5">
                                      <span className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Imagen del Elemento</span>
                                      
                                      <div className="border border-white/10 bg-slate-950 rounded-2xl p-3 flex flex-col gap-2.5 items-center justify-center min-h-[110px] relative overflow-hidden group/img">
                                        {hs.url ? (
                                          <>
                                            <img 
                                              src={hs.url ? (hs.url.startsWith('http') || hs.url.startsWith('data:') ? hs.url : `${import.meta.env.BASE_URL.replace(/\/$/, "")}${hs.url}`) : ''} 
                                              alt="Vista previa" 
                                              className="max-h-[100px] object-contain rounded-lg border border-white/10"
                                            />
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const newHotspots = [...activeScene.hotspots];
                                                newHotspots[index].url = '';
                                                const updated = {
                                                  ...scenes,
                                                  [activeSceneKey]: {
                                                    ...activeScene,
                                                    hotspots: newHotspots
                                                  }
                                                };
                                                saveToLocal(updated, true);
                                              }}
                                              className="absolute top-1.5 right-1.5 bg-red-500 hover:bg-red-600 text-white p-1.5 rounded-full shadow-lg transition-transform scale-90 active:scale-75 cursor-pointer z-10"
                                              title="Quitar Imagen"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </>
                                        ) : (
                                          <div className="text-center py-2 flex flex-col items-center justify-center">
                                            <ImageIcon className="w-7 h-7 text-gray-600 mb-1" />
                                            <span className="text-[10px] text-gray-500">Sin archivo seleccionado</span>
                                          </div>
                                        )}
                                      </div>

                                      <div className="flex gap-2">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setImageSelectorMode('hotspot');
                                            setTargetHotspotIndex(index);
                                            setImageSelectorOpen(true);
                                          }}
                                          className="flex-1 flex items-center justify-center gap-1.5 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-400 text-[10px] font-bold uppercase tracking-wider py-2.5 px-4 rounded-xl transition-all active:scale-95 cursor-pointer text-center"
                                        >
                                          <Layers className="w-3.5 h-3.5" />
                                          <span>Galería</span>
                                        </button>

                                        <label className="flex-1 flex items-center justify-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-bold uppercase tracking-wider py-2.5 px-4 rounded-xl cursor-pointer transition-all active:scale-95 text-center">
                                          <Upload className="w-3.5 h-3.5" />
                                          <span>Subir PC</span>
                                          <input 
                                            type="file" 
                                            accept="image/*"
                                            onChange={(e) => handleHotspotImageUpload(e, index)}
                                            className="hidden" 
                                          />
                                        </label>
                                      </div>

                                      <div className="space-y-1">
                                        <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">O pegar URL externa</label>
                                        <input 
                                          type="text" 
                                          value={hs.url || ''} 
                                          onChange={(e) => {
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].url = e.target.value;
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated);
                                          }}
                                          placeholder="https://..."
                                          className="w-full bg-slate-950 border border-white/10 rounded-xl px-2 py-1.5 text-xs text-white outline-none focus:border-amber-400 font-mono"
                                        />
                                      </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2">
                                      <div className="space-y-1">
                                        <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Ancho (px)</label>
                                        <input 
                                          type="number" 
                                          value={hs.ancho || 200} 
                                          onChange={(e) => {
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].ancho = parseInt(e.target.value) || 200;
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated);
                                          }}
                                          className="w-full bg-slate-950 border border-white/10 rounded-xl px-2 py-1.5 text-xs text-white outline-none focus:border-amber-400"
                                        />
                                      </div>
                                      <div className="space-y-1">
                                        <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Alto (px)</label>
                                        <input 
                                          type="number" 
                                          value={hs.alto || 150} 
                                          onChange={(e) => {
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].alto = parseInt(e.target.value) || 150;
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated);
                                          }}
                                          className="w-full bg-slate-950 border border-white/10 rounded-xl px-2 py-1.5 text-xs text-white outline-none focus:border-amber-400"
                                        />
                                      </div>
                                    </div>
                                  </>
                                )}

                                {itemTipo === 'lote' && (() => {
                                  const sheetsLoteMatch = sheetsLotes.find(l => 
                                    l.proyecto && l.proyecto.toString().trim().toLowerCase() === tourId.toLowerCase() &&
                                    l.manzana && l.manzana.toString().trim().toUpperCase() === (hs.manzana || '').toString().trim().toUpperCase() &&
                                    l.lote && l.lote.toString().trim() === (hs.lote || '').toString().trim()
                                  );

                                  return (
                                    <>
                                      <div className="space-y-3">
                                        {/* Estado del enlace con Sheets */}
                                        <div className={`p-2.5 rounded-xl border text-[10px] font-bold flex items-center gap-1.5 transition-all duration-300 ${
                                          sheetsLoteMatch 
                                            ? 'bg-green-500/10 border-green-500/30 text-green-400' 
                                            : (hs.manzana && hs.lote)
                                              ? 'bg-red-500/10 border-red-500/30 text-red-400 animate-pulse'
                                              : 'bg-slate-900 border-white/5 text-gray-400'
                                        }`}>
                                          <span>
                                            {sheetsLoteMatch 
                                              ? `✅ Sincronizado con Sheets (Fila encontrada)` 
                                              : (hs.manzana && hs.lote)
                                                ? `⚠️ No encontrado en Sheets (Verifica Manzana/Lote)`
                                                : `ℹ️ Completa Manzana y Lote para enlazar con Sheets`}
                                          </span>
                                        </div>

                                        <div className="space-y-1">
                                          <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Letra de la Manzana</label>
                                          <input 
                                            type="text" 
                                            value={hs.manzana || ''} 
                                            onChange={(e) => handleFieldChange(index, 'manzana', e.target.value.toUpperCase())}
                                            className="w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold"
                                            placeholder="ej: A, B, C..."
                                          />
                                        </div>

                                        <div className="space-y-1">
                                          <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Número de Lote</label>
                                          <input 
                                            type="text" 
                                            value={hs.lote || ''} 
                                            onChange={(e) => handleFieldChange(index, 'lote', e.target.value)}
                                            className="w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold"
                                            placeholder="ej: 1, 2, 3..."
                                          />
                                        </div>

                                        <div className="space-y-1">
                                          <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Estado de Disponibilidad {sheetsLoteMatch && '(En Sheets)'}</label>
                                          <select
                                            disabled={!!sheetsLoteMatch}
                                            value={hs.estado || 'Disponible'}
                                            onChange={(e) => handleFieldChange(index, 'estado', e.target.value)}
                                            className={`w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold cursor-pointer ${
                                              sheetsLoteMatch ? 'opacity-60 cursor-not-allowed bg-slate-950/60' : ''
                                            }`}
                                          >
                                            <option value="Disponible">Disponible (🟢 Verde)</option>
                                            <option value="Reservado con S/. 100">Reservado con S/. 100 (🟡 Amarillo)</option>
                                            <option value="Financiado">Financiado (🟠 Naranja)</option>
                                            <option value="Vendido">Vendido (🔴 Rojo)</option>
                                          </select>
                                        </div>

                                        <div className="space-y-1">
                                          <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Precio {sheetsLoteMatch && '(En Sheets)'}</label>
                                          <input 
                                            type="text" 
                                            disabled={!!sheetsLoteMatch}
                                            value={hs.precio || ''} 
                                            onChange={(e) => handleFieldChange(index, 'precio', e.target.value)}
                                            className={`w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold ${
                                              sheetsLoteMatch ? 'opacity-60 cursor-not-allowed bg-slate-950/60' : ''
                                            }`}
                                            placeholder="ej: S/. 45,000"
                                          />
                                        </div>

                                        <div className="space-y-1">
                                          <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Área m² {sheetsLoteMatch && '(En Sheets)'}</label>
                                          <input 
                                            type="text" 
                                            disabled={!!sheetsLoteMatch}
                                            value={hs.area || ''} 
                                            onChange={(e) => handleFieldChange(index, 'area', e.target.value)}
                                            className={`w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold ${
                                              sheetsLoteMatch ? 'opacity-60 cursor-not-allowed bg-slate-950/60' : ''
                                            }`}
                                            placeholder="ej: 120 m²"
                                          />
                                        </div>
                                      </div>
                                    </>
                                  );
                                })()}

                                {itemTipo === 'manzana' && (
                                  <>
                                    <div className="space-y-3">
                                      <div className="space-y-1">
                                        <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Nombre / Letra de la Manzana</label>
                                        <input 
                                          type="text" 
                                          value={hs.texto || ''} 
                                          onChange={(e) => handleFieldChange(index, 'texto', e.target.value)}
                                          className="w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold"
                                          placeholder="ej: MZ A, MANZANA B..."
                                        />
                                      </div>
                                      
                                      <p className="text-[9px] text-gray-500 italic mt-4 leading-relaxed bg-white/5 p-3 rounded-xl border border-white/5">
                                        💡 Puedes personalizar el color de fondo, color del texto, tamaño y fuente de este elemento en la pestaña superior "Estilo".
                                      </p>
                                    </div>
                                  </>
                                )}

                                {itemTipo === 'poligono' && (() => {
                                  const sheetsLoteMatch = sheetsLotes.find(l => 
                                    l.proyecto && l.proyecto.toString().trim().toLowerCase() === tourId.toLowerCase() &&
                                    l.manzana && l.manzana.toString().trim().toUpperCase() === (hs.manzana || '').toString().trim().toUpperCase() &&
                                    l.lote && l.lote.toString().trim() === (hs.lote || '').toString().trim()
                                  );

                                  return (
                                    <div className="space-y-3">
                                      {/* Estado del enlace con Sheets */}
                                      <div className={`p-2.5 rounded-xl border text-[10px] font-bold flex items-center gap-1.5 transition-all duration-300 ${
                                        sheetsLoteMatch 
                                          ? 'bg-green-500/10 border-green-500/30 text-green-400' 
                                          : (hs.manzana && hs.lote)
                                            ? 'bg-red-500/10 border-red-500/30 text-red-400 animate-pulse'
                                            : 'bg-slate-900 border-white/5 text-gray-400'
                                      }`}>
                                        <span>
                                          {sheetsLoteMatch 
                                            ? `✅ Sincronizado con Sheets (Fila encontrada)` 
                                            : (hs.manzana && hs.lote)
                                              ? `⚠️ No encontrado en Sheets (Verifica Manzana/Lote)`
                                              : `ℹ️ Completa Manzana y Lote para enlazar con Sheets`}
                                        </span>
                                      </div>

                                      <div className="grid grid-cols-2 gap-2">
                                        <div className="space-y-1">
                                          <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Manzana</label>
                                          <input 
                                            type="text" 
                                            value={hs.manzana || ''} 
                                            onChange={(e) => handleFieldChange(index, 'manzana', e.target.value.toUpperCase())}
                                            className="w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold"
                                            placeholder="ej: A"
                                          />
                                        </div>
                                        <div className="space-y-1">
                                          <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">N° Lote</label>
                                          <input 
                                            type="text" 
                                            value={hs.lote || ''} 
                                            onChange={(e) => handleFieldChange(index, 'lote', e.target.value)}
                                            className="w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold"
                                            placeholder="ej: 1"
                                          />
                                        </div>
                                      </div>

                                      <div className="space-y-1">
                                        <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Estado {sheetsLoteMatch && '(En Sheets)'}</label>
                                        <select
                                          disabled={!!sheetsLoteMatch}
                                          value={hs.estado || 'Disponible'}
                                          onChange={(e) => {
                                            const newEstado = e.target.value;
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].estado = newEstado;
                                            if (newEstado === 'Disponible') newHotspots[index].color = '#22c55e';
                                            else if (newEstado === 'Reservado con S/. 100') newHotspots[index].color = '#eab308';
                                            else if (newEstado === 'Financiado') newHotspots[index].color = '#f97316';
                                            else if (newEstado === 'Vendido') newHotspots[index].color = '#ef4444';
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated);
                                          }}
                                          className={`w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold cursor-pointer ${
                                            sheetsLoteMatch ? 'opacity-60 cursor-not-allowed bg-slate-950/60' : ''
                                          }`}
                                        >
                                          <option value="Disponible">Disponible (🟢 Verde)</option>
                                          <option value="Reservado con S/. 100">Reservado con S/. 100 (🟡 Amarillo)</option>
                                          <option value="Financiado">Financiado (🟠 Naranja)</option>
                                          <option value="Vendido">Vendido (🔴 Rojo)</option>
                                        </select>
                                      </div>

                                      <div className="grid grid-cols-2 gap-2">
                                        <div className="space-y-1">
                                          <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Precio {sheetsLoteMatch && '(Sheets)'}</label>
                                          <input 
                                            type="text" 
                                            disabled={!!sheetsLoteMatch}
                                            value={hs.precio || ''} 
                                            onChange={(e) => handleFieldChange(index, 'precio', e.target.value)}
                                            className={`w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold ${
                                              sheetsLoteMatch ? 'opacity-60 cursor-not-allowed bg-slate-950/60' : ''
                                            }`}
                                            placeholder="ej: S/. 45,000"
                                          />
                                        </div>
                                        <div className="space-y-1">
                                          <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Área m² {sheetsLoteMatch && '(Sheets)'}</label>
                                          <input 
                                            type="text" 
                                            disabled={!!sheetsLoteMatch}
                                            value={hs.area || ''} 
                                            onChange={(e) => handleFieldChange(index, 'area', e.target.value)}
                                            className={`w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold ${
                                              sheetsLoteMatch ? 'opacity-60 cursor-not-allowed bg-slate-950/60' : ''
                                            }`}
                                            placeholder="ej: 120 m²"
                                          />
                                        </div>
                                      </div>

                                      {/* Color de Relleno del Polígono */}
                                      <div className="space-y-1.5 pt-2 border-t border-white/5">
                                        <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Color de Relleno (Lote)</label>
                                        <div className="flex items-center gap-2">
                                          <input
                                            type="color"
                                            value={hs.color || '#22c55e'}
                                            onChange={(e) => {
                                              const newHotspots = [...activeScene.hotspots];
                                              newHotspots[index].color = e.target.value;
                                              const updated = {
                                                ...scenes,
                                                [activeSceneKey]: {
                                                  ...activeScene,
                                                  hotspots: newHotspots
                                                }
                                              };
                                              saveToLocal(updated);
                                            }}
                                            className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer"
                                          />
                                          <div className="flex items-center gap-1.5 flex-wrap flex-1">
                                            {[
                                              { name: 'Disp.', col: '#22c55e' },
                                              { name: 'Res.', col: '#eab308' },
                                              { name: 'Fin.', col: '#f97316' },
                                              { name: 'Vend.', col: '#ef4444' },
                                              { name: 'Sep.', col: '#3b82f6' },
                                              { name: 'Mor.', col: '#8b5cf6' }
                                            ].map(palette => (
                                              <button
                                                type="button"
                                                key={palette.col}
                                                onClick={() => {
                                                  const newHotspots = [...activeScene.hotspots];
                                                  newHotspots[index].color = palette.col;
                                                  const updated = {
                                                    ...scenes,
                                                    [activeSceneKey]: {
                                                      ...activeScene,
                                                      hotspots: newHotspots
                                                    }
                                                  };
                                                  saveToLocal(updated);
                                                }}
                                                className="w-5 h-5 rounded-full border border-white/20 transition-transform hover:scale-110 active:scale-95 shadow-sm"
                                                style={{ backgroundColor: palette.col }}
                                                title={palette.name}
                                              />
                                            ))}
                                          </div>
                                        </div>
                                      </div>

                                      {/* Transparencia / Opacidad del Relleno */}
                                      <div className="space-y-1">
                                        <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                          <span>Opacidad / Transparencia</span>
                                          <span className="font-mono text-amber-400">{Math.round((hs.opacidad ?? 0.6) * 100)}%</span>
                                        </div>
                                        <input 
                                          type="range"
                                          min="0.05"
                                          max="1.0"
                                          step="0.05"
                                          value={hs.opacidad ?? 0.6}
                                          onChange={(e) => {
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].opacidad = parseFloat(e.target.value);
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated);
                                          }}
                                          className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                        />
                                      </div>

                                      {/* Color y Grosor del Borde */}
                                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/5">
                                        <div className="space-y-1">
                                          <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Color de Borde</label>
                                          <div className="flex items-center gap-1.5">
                                            <input
                                              type="color"
                                              value={hs.colorBorde || '#ffffff'}
                                              onInput={(e) => {
                                                const newHotspots = [...activeScene.hotspots];
                                                newHotspots[index].colorBorde = e.target.value;
                                                const updated = {
                                                  ...scenes,
                                                  [activeSceneKey]: {
                                                    ...activeScene,
                                                    hotspots: newHotspots
                                                  }
                                                };
                                                saveToLocal(updated);
                                              }}
                                              onChange={(e) => {
                                                const newHotspots = [...activeScene.hotspots];
                                                newHotspots[index].colorBorde = e.target.value;
                                                const updated = {
                                                  ...scenes,
                                                  [activeSceneKey]: {
                                                    ...activeScene,
                                                    hotspots: newHotspots
                                                  }
                                                };
                                                saveToLocal(updated, true);
                                              }}
                                              className="w-7 h-7 rounded-lg bg-transparent border-0 cursor-pointer"
                                            />
                                            <span className="text-[9px] font-mono text-gray-400">{hs.colorBorde || '#ffffff'}</span>
                                          </div>
                                        </div>

                                        <div className="space-y-1">
                                          <div className="flex justify-between items-center text-[9px] font-bold text-gray-500 uppercase tracking-wider">
                                            <span>Grosor Borde</span>
                                            <span className="font-mono text-white">{hs.grosorBorde || 2}px</span>
                                          </div>
                                          <input 
                                            type="range"
                                            min="1"
                                            max="8"
                                            step="1"
                                            value={hs.grosorBorde || 2}
                                            onChange={(e) => {
                                              const newHotspots = [...activeScene.hotspots];
                                              newHotspots[index].grosorBorde = parseInt(e.target.value);
                                              const updated = {
                                                ...scenes,
                                                [activeSceneKey]: {
                                                  ...activeScene,
                                                  hotspots: newHotspots
                                                }
                                              };
                                              saveToLocal(updated);
                                            }}
                                            className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                          />
                                        </div>
                                      </div>

                                      {/* Toggles de visibilidad */}
                                      <div className="space-y-1.5 pt-2 border-t border-white/5 select-none">
                                        <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                          <input
                                            type="checkbox"
                                            checked={hs.mostrarRelleno !== false}
                                            onChange={(e) => {
                                              const newHotspots = [...activeScene.hotspots];
                                              newHotspots[index].mostrarRelleno = e.target.checked;
                                              const updated = {
                                                ...scenes,
                                                [activeSceneKey]: {
                                                  ...activeScene,
                                                  hotspots: newHotspots
                                                }
                                              };
                                              saveToLocal(updated);
                                            }}
                                            className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                          />
                                          <span>Mostrar Superficie de Color</span>
                                        </label>

                                        <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                          <input
                                            type="checkbox"
                                            checked={hs.mostrarBorde !== false}
                                            onChange={(e) => {
                                              const newHotspots = [...activeScene.hotspots];
                                              newHotspots[index].mostrarBorde = e.target.checked;
                                              const updated = {
                                                ...scenes,
                                                [activeSceneKey]: {
                                                  ...activeScene,
                                                  hotspots: newHotspots
                                                }
                                              };
                                              saveToLocal(updated);
                                            }}
                                            className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                          />
                                          <span>Mostrar Líneas Perimetrales</span>
                                        </label>

                                        <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                          <input
                                            type="checkbox"
                                            checked={hs.mostrarEtiqueta !== false}
                                            onChange={(e) => {
                                              const newHotspots = [...activeScene.hotspots];
                                              newHotspots[index].mostrarEtiqueta = e.target.checked;
                                              const updated = {
                                                ...scenes,
                                                [activeSceneKey]: {
                                                  ...activeScene,
                                                  hotspots: newHotspots
                                                }
                                              };
                                              saveToLocal(updated);
                                            }}
                                            className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                          />
                                          <span>Mostrar Etiqueta 3D Flotante</span>
                                        </label>
                                      </div>

                                      {/* SECCIÓN: Medidas de los Lados del Terreno (Perímetro) */}
                                      <div className="pt-3 border-t border-white/5 space-y-3">
                                        <div className="flex items-center justify-between">
                                          <div className="flex items-center gap-1.5">
                                            <Ruler className="w-3.5 h-3.5 text-amber-400" />
                                            <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">Medidas de los Lados</span>
                                          </div>
                                          <span className="text-[9px] font-mono text-gray-500">{(hs.vertices?.length || 0)} lados</span>
                                        </div>

                                        <p className="text-[9px] text-gray-400 leading-tight">
                                          Escribe la medida de cada lado (ej: <span className="text-amber-400 font-mono">LARGO: 16.40 m</span>). Si dejas un lado vacío, no se mostrará nada.
                                        </p>

                                        {/* Lista de cada Lado */}
                                        <div className="space-y-2">
                                          {Array.from({ length: hs.vertices?.length || 0 }).map((_, sideIdx) => {
                                            const numVerts = hs.vertices?.length || 0;
                                            const vFrom = sideIdx + 1;
                                            const vTo = ((sideIdx + 1) % numVerts) + 1;
                                            const currentMedida = hs.medidasLados?.[sideIdx] || { texto: '', lado: 'exterior', invertido: false };

                                            const updateSide = (field, value) => {
                                              const newHotspots = [...activeScene.hotspots];
                                              const currentSides = Array.isArray(newHotspots[index].medidasLados) 
                                                ? [...newHotspots[index].medidasLados] 
                                                : [];
                                              
                                              while (currentSides.length < numVerts) {
                                                currentSides.push({ texto: '', lado: 'exterior', invertido: false });
                                              }

                                              currentSides[sideIdx] = {
                                                ...currentSides[sideIdx],
                                                [field]: value
                                              };

                                              newHotspots[index].medidasLados = currentSides;
                                              const updated = {
                                                ...scenes,
                                                [activeSceneKey]: {
                                                  ...activeScene,
                                                  hotspots: newHotspots
                                                }
                                              };
                                              saveToLocal(updated);
                                            };

                                            return (
                                              <div key={sideIdx} className="bg-slate-950/70 border border-white/5 rounded-xl p-2.5 space-y-2">
                                                <div className="flex items-center justify-between">
                                                  <span className="text-[9px] font-bold uppercase tracking-wider text-gray-300 flex items-center gap-1">
                                                    <span className="w-4 h-4 rounded bg-amber-500/20 text-amber-400 flex items-center justify-center font-mono text-[8px]">
                                                      {sideIdx + 1}
                                                    </span>
                                                    Lado {sideIdx + 1} <span className="text-gray-500 font-mono text-[8px]">(V{vFrom} → V{vTo})</span>
                                                  </span>

                                                  <div className="flex items-center gap-1">
                                                    {/* Botón Exterior / Interior */}
                                                    <button
                                                      type="button"
                                                      onClick={() => updateSide('lado', currentMedida.lado === 'interior' ? 'exterior' : 'interior')}
                                                      className={`text-[8px] font-bold px-2 py-0.5 rounded transition-all cursor-pointer ${
                                                        currentMedida.lado === 'interior'
                                                          ? 'bg-blue-500/20 text-blue-300 border border-blue-400/30'
                                                          : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                                                      }`}
                                                      title="Cambiar orientación: Exterior o Interior del lote"
                                                    >
                                                      {currentMedida.lado === 'interior' ? 'Interior' : 'Exterior'}
                                                    </button>

                                                    {/* Botón Invertir Giro (180°) */}
                                                    <button
                                                      type="button"
                                                      onClick={() => updateSide('invertido', !currentMedida.invertido)}
                                                      className={`p-1 rounded transition-all cursor-pointer ${
                                                        currentMedida.invertido
                                                          ? 'bg-amber-500 text-slate-950 shadow-sm'
                                                          : 'bg-white/5 hover:bg-white/10 text-gray-400'
                                                      }`}
                                                      title="Invertir dirección de lectura del texto (180°)"
                                                    >
                                                      <RotateCw className="w-3 h-3" />
                                                    </button>
                                                  </div>
                                                </div>

                                                <input
                                                  type="text"
                                                  value={currentMedida.texto || ''}
                                                  onChange={(e) => updateSide('texto', e.target.value)}
                                                  placeholder={`ej: FRENTE: 9 metros (vacío = oculto)`}
                                                  className="w-full bg-slate-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-amber-300 outline-none focus:border-amber-400 font-semibold"
                                                />

                                                {/* Controles individuales de Tamaño y Separación para este Lado */}
                                                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/5">
                                                  <div className="space-y-1">
                                                    <div className="flex justify-between items-center text-[8px] font-bold text-gray-500 uppercase tracking-wider">
                                                      <span>Tamaño</span>
                                                      <span className="font-mono text-amber-300">{currentMedida.fontSize || hs.medidasEstilo?.fontSize || 14}px</span>
                                                    </div>
                                                    <input
                                                      type="range"
                                                      min="8"
                                                      max="28"
                                                      step="1"
                                                      value={currentMedida.fontSize || hs.medidasEstilo?.fontSize || 14}
                                                      onChange={(e) => updateSide('fontSize', parseInt(e.target.value))}
                                                      className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                                    />
                                                  </div>

                                                  <div className="space-y-1">
                                                    <div className="flex justify-between items-center text-[8px] font-bold text-gray-500 uppercase tracking-wider">
                                                      <span>Separación</span>
                                                      <span className="font-mono text-amber-300">
                                                        {(((currentMedida.offset !== undefined ? currentMedida.offset : (hs.medidasEstilo?.offset ?? 0.35))) * 10).toFixed(1)}
                                                      </span>
                                                    </div>
                                                    <input
                                                      type="range"
                                                      min="0.05"
                                                      max="1.5"
                                                      step="0.05"
                                                      value={currentMedida.offset !== undefined ? currentMedida.offset : (hs.medidasEstilo?.offset ?? 0.35)}
                                                      onChange={(e) => updateSide('offset', parseFloat(e.target.value))}
                                                      className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                                    />
                                                  </div>
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>

                                        {/* Opciones Generales de Estilo y Relieve para las Medidas */}
                                        <div className="bg-slate-950/40 border border-white/5 rounded-xl p-2.5 space-y-2.5">
                                          <span className="text-[9px] font-bold text-gray-400 uppercase tracking-wider block">
                                            Estilo General de las Medidas
                                          </span>

                                          <div className="flex items-center justify-between gap-3">
                                            {/* Color de Texto */}
                                            <div className="flex-1 space-y-1">
                                              <label className="text-[8px] font-bold text-gray-500 uppercase tracking-wider block">Color Texto</label>
                                              <div className="flex items-center gap-2 bg-slate-900 border border-white/10 rounded-lg px-2 py-1">
                                                <input
                                                  type="color"
                                                  value={hs.medidasEstilo?.colorTexto || '#fbff00'}
                                                  onChange={(e) => {
                                                    const newHotspots = [...activeScene.hotspots];
                                                    newHotspots[index].medidasEstilo = {
                                                      ...(newHotspots[index].medidasEstilo || {}),
                                                      colorTexto: e.target.value
                                                    };
                                                    const updated = {
                                                      ...scenes,
                                                      [activeSceneKey]: {
                                                        ...activeScene,
                                                        hotspots: newHotspots
                                                      }
                                                    };
                                                    saveToLocal(updated);
                                                  }}
                                                  className="w-5 h-5 rounded bg-transparent border-0 cursor-pointer"
                                                />
                                                <span className="text-[9px] font-mono text-gray-300">{hs.medidasEstilo?.colorTexto || '#fbff00'}</span>
                                              </div>
                                            </div>

                                            {/* Checkboxes de relieve 3D y sombra */}
                                            <div className="flex items-center gap-3 pt-3">
                                              <label className="flex items-center gap-1.5 cursor-pointer text-[8px] font-bold uppercase tracking-wider text-gray-400">
                                                <input
                                                  type="checkbox"
                                                  checked={hs.medidasEstilo?.volumen3D !== 0}
                                                  onChange={(e) => {
                                                    const newHotspots = [...activeScene.hotspots];
                                                    newHotspots[index].medidasEstilo = {
                                                      ...(newHotspots[index].medidasEstilo || {}),
                                                      volumen3D: e.target.checked ? 5 : 0,
                                                      strokeGrosor: e.target.checked ? 1 : 0
                                                    };
                                                    const updated = {
                                                      ...scenes,
                                                      [activeSceneKey]: {
                                                        ...activeScene,
                                                        hotspots: newHotspots
                                                      }
                                                    };
                                                    saveToLocal(updated);
                                                  }}
                                                  className="w-3 h-3 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                                />
                                                <span>Relieve 3D</span>
                                              </label>

                                              <label className="flex items-center gap-1.5 cursor-pointer text-[8px] font-bold uppercase tracking-wider text-gray-400">
                                                <input
                                                  type="checkbox"
                                                  checked={hs.medidasEstilo?.sombra !== false}
                                                  onChange={(e) => {
                                                    const newHotspots = [...activeScene.hotspots];
                                                    newHotspots[index].medidasEstilo = {
                                                      ...(newHotspots[index].medidasEstilo || {}),
                                                      sombra: e.target.checked
                                                    };
                                                    const updated = {
                                                      ...scenes,
                                                      [activeSceneKey]: {
                                                        ...activeScene,
                                                        hotspots: newHotspots
                                                      }
                                                    };
                                                    saveToLocal(updated);
                                                  }}
                                                  className="w-3 h-3 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                                />
                                                <span>Sombra</span>
                                              </label>
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })()}

                                {itemTipo === 'linea' && (
                                  <div className="space-y-3">
                                    <div className="space-y-1">
                                      <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Nombre / Descripción de la Línea</label>
                                      <input 
                                        type="text" 
                                        value={hs.texto || ''} 
                                        onChange={(e) => handleFieldChange(index, 'texto', e.target.value)}
                                        className="w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold"
                                        placeholder="ej: Límite de Propiedad, Calle Principal..."
                                      />
                                    </div>

                                    <div className="space-y-1.5 pt-2 border-t border-white/5">
                                      <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Color de la Línea</label>
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="color"
                                          value={hs.color || '#f59e0b'}
                                          onChange={(e) => {
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].color = e.target.value;
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated);
                                          }}
                                          className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer"
                                        />
                                        <div className="flex items-center gap-1.5 flex-wrap flex-1">
                                          {['#f59e0b', '#ef4444', '#22c55e', '#3b82f6', '#ffffff', '#a855f7'].map(col => (
                                            <button
                                              type="button"
                                              key={col}
                                              onClick={() => {
                                                const newHotspots = [...activeScene.hotspots];
                                                newHotspots[index].color = col;
                                                const updated = {
                                                  ...scenes,
                                                  [activeSceneKey]: {
                                                    ...activeScene,
                                                    hotspots: newHotspots
                                                  }
                                                };
                                                saveToLocal(updated);
                                              }}
                                              className="w-5 h-5 rounded-full border border-white/20 transition-transform hover:scale-110 active:scale-95 shadow-sm"
                                              style={{ backgroundColor: col }}
                                            />
                                          ))}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="space-y-1">
                                      <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                        <span>Grosor de Trazo</span>
                                        <span className="font-mono text-white">{hs.grosorBorde || 3}px</span>
                                      </div>
                                      <input 
                                        type="range"
                                        min="1"
                                        max="10"
                                        step="1"
                                        value={hs.grosorBorde || 3}
                                        onChange={(e) => {
                                          const newHotspots = [...activeScene.hotspots];
                                          newHotspots[index].grosorBorde = parseInt(e.target.value);
                                          const updated = {
                                            ...scenes,
                                            [activeSceneKey]: {
                                              ...activeScene,
                                              hotspots: newHotspots
                                            }
                                          };
                                          saveToLocal(updated);
                                        }}
                                        className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                      />
                                    </div>

                                    <div className="pt-2 border-t border-white/5 select-none">
                                      <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                        <input
                                          type="checkbox"
                                          checked={hs.mostrarEtiqueta ?? false}
                                          onChange={(e) => {
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].mostrarEtiqueta = e.target.checked;
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated);
                                          }}
                                          className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                        />
                                        <span>Mostrar Etiqueta de Texto Flotante</span>
                                      </label>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* SUB-PESTAÑA 2: ESTILO */}
                            {activeHotspotTab === 'estilo' && (itemTipo === 'hotspot' || itemTipo === 'texto' || itemTipo === 'manzana' || itemTipo === 'linea') && (
                              <div className="space-y-2.5 animate-fade-in">
                                {/* Tamaño de Letra */}
                                <div className="space-y-1">
                                  <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                    <span>Tamaño de Letra</span>
                                    <span className="font-mono text-white">{hs.fontSize || (itemTipo === 'texto' ? 14 : (itemTipo === 'manzana' ? 13 : (itemTipo === 'linea' ? 16 : 10)))}px</span>
                                  </div>
                                  <input 
                                    type="range"
                                    min="10"
                                    max="50"
                                    value={hs.fontSize || (itemTipo === 'texto' ? 14 : (itemTipo === 'manzana' ? 13 : (itemTipo === 'linea' ? 16 : 10)))}
                                    onChange={(e) => {
                                      const newHotspots = [...activeScene.hotspots];
                                      newHotspots[index].fontSize = parseInt(e.target.value);
                                      const updated = {
                                        ...scenes,
                                        [activeSceneKey]: {
                                          ...activeScene,
                                          hotspots: newHotspots
                                        }
                                      };
                                      saveToLocal(updated);
                                    }}
                                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                  />
                                </div>

                                {/* Color de Texto */}
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Color del Texto</label>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="color"
                                      value={hs.colorTexto || '#ffffff'}
                                      onChange={(e) => {
                                        const newHotspots = [...activeScene.hotspots];
                                        newHotspots[index].colorTexto = e.target.value;
                                        const updated = {
                                          ...scenes,
                                          [activeSceneKey]: {
                                            ...activeScene,
                                            hotspots: newHotspots
                                          }
                                        };
                                        saveToLocal(updated);
                                      }}
                                      className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer"
                                    />
                                    <span className="text-[10px] font-mono">{hs.colorTexto || '#ffffff'}</span>
                                  </div>
                                </div>

                                {/* Color de Fondo */}
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Color de Fondo del Texto</label>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="color"
                                      disabled={hs.fondoTransparente}
                                      value={hs.colorFondo || '#0f172a'}
                                      onChange={(e) => {
                                        const newHotspots = [...activeScene.hotspots];
                                        newHotspots[index].colorFondo = e.target.value;
                                        const updated = {
                                          ...scenes,
                                          [activeSceneKey]: {
                                            ...activeScene,
                                            hotspots: newHotspots
                                          }
                                        };
                                        saveToLocal(updated);
                                      }}
                                      className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer disabled:opacity-40"
                                    />
                                    <span className="text-[10px] font-mono">{hs.fondoTransparente ? 'Transparente' : (hs.colorFondo || '#0f172a')}</span>
                                  </div>
                                </div>

                                {/* Tipografía */}
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Tipografía</label>
                                  <select
                                    value={hs.fuente || 'Montserrat'}
                                    onChange={(e) => {
                                      const newHotspots = [...activeScene.hotspots];
                                      newHotspots[index].fuente = e.target.value;
                                      const updated = {
                                        ...scenes,
                                        [activeSceneKey]: {
                                          ...activeScene,
                                          hotspots: newHotspots
                                        }
                                      };
                                      saveToLocal(updated);
                                    }}
                                    className="w-full bg-slate-950 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400 font-semibold"
                                  >
                                    <option value="Montserrat">Montserrat (Geométrica Premium)</option>
                                    <option value="Poppins">Poppins (Redondeada Moderna)</option>
                                    <option value="Archivo Black">Archivo Black (Ultra Robusta)</option>
                                    <option value="Syne">Syne (Ancha Artística)</option>
                                    <option value="Outfit">Outfit (Geométrica Fuerte)</option>
                                    <option value="Anton">Anton (Condensada de Impacto)</option>
                                    <option value="Unbounded">Unbounded (Súper Ancha Futurista)</option>
                                  </select>
                                </div>

                                {/* Fondo Transparente */}
                                <div className="pt-1 select-none">
                                  <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                    <input
                                      type="checkbox"
                                      checked={hs.fondoTransparente ?? false}
                                      onChange={(e) => {
                                        const newHotspots = [...activeScene.hotspots];
                                        newHotspots[index].fondoTransparente = e.target.checked;
                                        const updated = {
                                          ...scenes,
                                          [activeSceneKey]: {
                                            ...activeScene,
                                            hotspots: newHotspots
                                          }
                                        };
                                        saveToLocal(updated, true);
                                      }}
                                      className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                    />
                                    <span>Fondo Transparente</span>
                                  </label>
                                </div>

                                {/* Mostrar texto siempre */}
                                <div className="pt-1 select-none">
                                  <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                    <input
                                      type="checkbox"
                                      checked={hs.mostrarTextoSiempre ?? true}
                                      onChange={(e) => {
                                        const newHotspots = [...activeScene.hotspots];
                                        newHotspots[index].mostrarTextoSiempre = e.target.checked;
                                        const updated = {
                                          ...scenes,
                                          [activeSceneKey]: {
                                            ...activeScene,
                                            hotspots: newHotspots
                                          }
                                        };
                                        saveToLocal(updated, true);
                                      }}
                                      className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                    />
                                    <span>Mostrar texto siempre</span>
                                  </label>
                                </div>

                                {/* Negrita y Cursiva */}
                                <div className="flex gap-4 pt-1 select-none">
                                  <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                    <input
                                      type="checkbox"
                                      checked={itemTipo === 'texto' ? (hs.negrita !== false) : (hs.negrita ?? false)}
                                      onChange={(e) => {
                                        const newHotspots = [...activeScene.hotspots];
                                        newHotspots[index].negrita = e.target.checked;
                                        const updated = {
                                          ...scenes,
                                          [activeSceneKey]: {
                                            ...activeScene,
                                            hotspots: newHotspots
                                          }
                                        };
                                        saveToLocal(updated, true);
                                      }}
                                      className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                    />
                                    <span className="font-bold">Negrita (B)</span>
                                  </label>

                                  <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                    <input
                                      type="checkbox"
                                      checked={hs.cursiva ?? false}
                                      onChange={(e) => {
                                        const newHotspots = [...activeScene.hotspots];
                                        newHotspots[index].cursiva = e.target.checked;
                                        const updated = {
                                          ...scenes,
                                          [activeSceneKey]: {
                                            ...activeScene,
                                            hotspots: newHotspots
                                          }
                                        };
                                        saveToLocal(updated, true);
                                      }}
                                      className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                    />
                                    <span className="italic">Cursiva (I)</span>
                                  </label>
                                </div>

                                {/* SECCIÓN EXCLUSIVA: EFECTO 3D & VOLUMEN DE LETRAS */}
                                {itemTipo === 'texto' && (
                                  <div className="pt-3 border-t border-white/10 space-y-3">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                                        <span>✨</span> Volumen y Relieve 3D
                                      </span>
                                      <span className="text-[8px] bg-amber-500/10 text-amber-400 px-2 py-0.5 rounded-full border border-amber-500/20 font-bold uppercase">
                                        Pro 3D
                                      </span>
                                    </div>

                                    {/* Slider Volumen 3D (Extrusión de canto) */}
                                    <div className="space-y-1">
                                      <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                        <span>Profundidad / Volumen 3D</span>
                                        <span className="font-mono text-white">{hs.volumen3D ?? (hs.posicionTipo === 'muro' || hs.posicionTipo === 'piso' ? 4 : 0)}px</span>
                                      </div>
                                      <input 
                                        type="range"
                                        min="0"
                                        max="16"
                                        step="1"
                                        value={hs.volumen3D ?? (hs.posicionTipo === 'muro' || hs.posicionTipo === 'piso' ? 4 : 0)}
                                        onInput={(e) => {
                                          const newHotspots = [...activeScene.hotspots];
                                          newHotspots[index].volumen3D = parseInt(e.target.value);
                                          const updated = {
                                            ...scenes,
                                            [activeSceneKey]: {
                                              ...activeScene,
                                              hotspots: newHotspots
                                            }
                                          };
                                          saveToLocal(updated);
                                        }}
                                        onChange={(e) => {
                                          const newHotspots = [...activeScene.hotspots];
                                          newHotspots[index].volumen3D = parseInt(e.target.value);
                                          const updated = {
                                            ...scenes,
                                            [activeSceneKey]: {
                                              ...activeScene,
                                              hotspots: newHotspots
                                            }
                                          };
                                          saveToLocal(updated, true);
                                        }}
                                        className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                      />
                                    </div>

                                    {/* Slider Dirección / Ángulo 3D continuo (0° a 360°) */}
                                    <div className="space-y-1">
                                      <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                        <span className="flex items-center gap-1.5">
                                          <span>Dirección / Ángulo 3D</span>
                                          <span 
                                            className="inline-block transition-transform duration-150 font-bold text-amber-400"
                                            style={{ transform: `rotate(${hs.direccion3D ?? 45}deg)` }}
                                            title="Orientación del volumen"
                                          >
                                            ➔
                                          </span>
                                        </span>
                                        <span className="font-mono text-amber-400 font-bold">{hs.direccion3D ?? 45}°</span>
                                      </div>
                                      <input 
                                        type="range"
                                        min="0"
                                        max="360"
                                        step="5"
                                        value={hs.direccion3D ?? 45}
                                        onInput={(e) => {
                                          const newHotspots = [...activeScene.hotspots];
                                          newHotspots[index].direccion3D = parseInt(e.target.value);
                                          const updated = {
                                            ...scenes,
                                            [activeSceneKey]: {
                                              ...activeScene,
                                              hotspots: newHotspots
                                            }
                                          };
                                          saveToLocal(updated);
                                        }}
                                        onChange={(e) => {
                                          const newHotspots = [...activeScene.hotspots];
                                          newHotspots[index].direccion3D = parseInt(e.target.value);
                                          const updated = {
                                            ...scenes,
                                            [activeSceneKey]: {
                                              ...activeScene,
                                              hotspots: newHotspots
                                            }
                                          };
                                          saveToLocal(updated, true);
                                        }}
                                        className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                      />
                                    </div>

                                    {/* Color del Canto 3D */}
                                    <div className="space-y-1">
                                      <label className="text-[9px] font-bold text-gray-400 uppercase tracking-wider block">Color Canto / Relieve 3D</label>
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="color"
                                          value={hs.colorCanto || '#020617'}
                                          onInput={(e) => {
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].colorCanto = e.target.value;
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated);
                                          }}
                                          onChange={(e) => {
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].colorCanto = e.target.value;
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated, true);
                                          }}
                                          className="w-7 h-7 rounded-lg bg-transparent border-0 cursor-pointer"
                                        />
                                        <span className="text-[9px] font-mono text-gray-300">{hs.colorCanto || '#020617'}</span>
                                      </div>
                                    </div>

                                    {/* Contorno y Color de Borde (Stroke) */}
                                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/5">
                                      <div className="space-y-1">
                                        <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                          <span>Borde (Stroke)</span>
                                          <span className="font-mono text-white">{hs.strokeGrosor ?? (hs.posicionTipo === 'muro' || hs.posicionTipo === 'piso' ? 1 : 0)}px</span>
                                        </div>
                                        <input 
                                          type="range"
                                          min="0"
                                          max="4"
                                          step="1"
                                          value={hs.strokeGrosor ?? (hs.posicionTipo === 'muro' || hs.posicionTipo === 'piso' ? 1 : 0)}
                                          onInput={(e) => {
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].strokeGrosor = parseInt(e.target.value);
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated);
                                          }}
                                          onChange={(e) => {
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].strokeGrosor = parseInt(e.target.value);
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated, true);
                                          }}
                                          className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                        />
                                      </div>

                                      <div className="space-y-1">
                                        <label className="text-[9px] font-bold text-gray-400 uppercase tracking-wider block">Color Borde</label>
                                        <div className="flex items-center gap-2">
                                          <input
                                            type="color"
                                            value={hs.colorStroke || '#000000'}
                                            onInput={(e) => {
                                              const newHotspots = [...activeScene.hotspots];
                                              newHotspots[index].colorStroke = e.target.value;
                                              const updated = {
                                                ...scenes,
                                                [activeSceneKey]: {
                                                  ...activeScene,
                                                  hotspots: newHotspots
                                                }
                                              };
                                              saveToLocal(updated);
                                            }}
                                            onChange={(e) => {
                                              const newHotspots = [...activeScene.hotspots];
                                              newHotspots[index].colorStroke = e.target.value;
                                              const updated = {
                                                ...scenes,
                                                [activeSceneKey]: {
                                                  ...activeScene,
                                                  hotspots: newHotspots
                                                }
                                              };
                                              saveToLocal(updated, true);
                                            }}
                                            className="w-7 h-7 rounded-lg bg-transparent border-0 cursor-pointer"
                                          />
                                          <span className="text-[9px] font-mono text-gray-300">{hs.colorStroke || '#000000'}</span>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* SUB-PESTAÑA 3: DIMENSIONES Y 3D */}
                            {activeHotspotTab === 'dimensiones' && (
                              <div className="space-y-2.5 animate-fade-in">
                                {/* GESTOR DE VÉRTICES PARA POLÍGONOS Y LÍNEAS */}
                                {(itemTipo === 'poligono' || itemTipo === 'linea') ? (
                                  <div className="space-y-3">
                                    <div className="flex justify-between items-center">
                                      <span className="text-[10px] font-bold text-gray-300 uppercase tracking-wider">
                                        {itemTipo === 'poligono' ? 'Esquinas del Lote' : 'Puntos de la Línea'}
                                      </span>
                                      <span className="text-[10px] font-mono font-bold bg-amber-500/10 text-amber-400 px-2 py-0.5 rounded-full border border-amber-500/20">
                                        {hs.vertices?.length || 0} vértices
                                      </span>
                                    </div>

                                    <div className="flex gap-2">
                                      <button
                                        type="button"
                                        onClick={() => handleAddVertex(index)}
                                        className="flex-1 flex items-center justify-center gap-1 bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-bold uppercase tracking-wider py-2 px-3 rounded-xl transition-all active:scale-95 cursor-pointer"
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>+ Añadir Esquina</span>
                                      </button>

                                      <button
                                        type="button"
                                        disabled={(hs.vertices?.length || 0) <= (itemTipo === 'linea' ? 2 : 3)}
                                        onClick={() => handleDeleteVertex(index)}
                                        className="flex-1 flex items-center justify-center gap-1 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 text-[10px] font-bold uppercase tracking-wider py-2 px-3 rounded-xl transition-all active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                      >
                                        <Minus className="w-3.5 h-3.5" />
                                        <span>- Quitar Última</span>
                                      </button>
                                    </div>

                                    <p className="text-[9px] text-gray-400 italic bg-slate-950 p-2.5 rounded-xl border border-white/5 leading-relaxed">
                                      💡 Arrastra los pines numéricos <strong className="text-amber-400 font-mono">(1, 2, 3...)</strong> directamente sobre el visor 3D para calzar las esquinas con el terreno o calles.
                                    </p>

                                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                                      {hs.vertices?.map((v, vIdx) => (
                                        <div key={vIdx} className="flex items-center justify-between p-2 bg-slate-950/80 rounded-xl border border-white/5 text-[10px]">
                                          <div className="flex items-center gap-2 font-mono">
                                            <span className="w-5 h-5 rounded-full bg-amber-500 text-slate-950 font-bold flex items-center justify-center text-[9px]">
                                              {vIdx + 1}
                                            </span>
                                            <span className="text-gray-400">
                                              [{v[0]?.toFixed(1)}, {v[1]?.toFixed(1)}, {v[2]?.toFixed(1)}]
                                            </span>
                                          </div>
                                          {(hs.vertices.length > (itemTipo === 'linea' ? 2 : 3)) && (
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteVertex(index, vIdx)}
                                              className="text-gray-500 hover:text-red-400 transition-colors p-1"
                                              title="Borrar este punto"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          )}
                                        </div>
                                      ))}
                                    </div>

                                    {/* Ajustes 3D de la Etiqueta de la Línea */}
                                    {itemTipo === 'linea' && (
                                      <div className="space-y-2.5 pt-3 border-t border-white/10">
                                        <div className="flex items-center justify-between">
                                          <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                                            Orientación y Ajuste 3D del Texto
                                          </span>
                                        </div>

                                        {/* Orientación (2D, Piso, Muro) */}
                                        <div className="space-y-1">
                                          <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Orientación Espacial</label>
                                          <div className="flex gap-1 bg-slate-950 p-1 rounded-xl border border-white/5">
                                            {['2d', 'piso', 'muro'].map((mode) => (
                                              <button
                                                type="button"
                                                key={mode}
                                                onClick={() => {
                                                  const newHotspots = [...activeScene.hotspots];
                                                  newHotspots[index].posicionTipo = mode;
                                                  if (mode === 'muro') {
                                                    newHotspots[index].rotacion = 0;
                                                  }
                                                  const updated = {
                                                    ...scenes,
                                                    [activeSceneKey]: {
                                                      ...activeScene,
                                                      hotspots: newHotspots
                                                    }
                                                  };
                                                  saveToLocal(updated);
                                                }}
                                                className={`flex-1 py-1 rounded-lg text-[9px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
                                                  (hs.posicionTipo || '2d') === mode
                                                    ? 'bg-amber-500 text-slate-950 shadow-md font-extrabold'
                                                    : 'text-gray-400 hover:text-white hover:bg-white/5'
                                                }`}
                                              >
                                                {mode === '2d' ? '2D' : mode === 'piso' ? 'PISO' : 'MURO'}
                                              </button>
                                            ))}
                                          </div>
                                        </div>

                                        {/* Transparencia */}
                                        <div className="space-y-1">
                                          <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                            <span>Transparencia</span>
                                            <span className="font-mono text-white">{hs.opacidad ?? 1.0}</span>
                                          </div>
                                          <input 
                                            type="range"
                                            min="0.1"
                                            max="1.0"
                                            step="0.1"
                                            value={hs.opacidad ?? 1.0}
                                            onChange={(e) => handleOpacityChange(index, e.target.value)}
                                            className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                          />
                                        </div>

                                        {/* Escala */}
                                        <div className="space-y-1">
                                          <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                            <span>Escala ({Math.round((hs.escala ?? 1.0) * 100)}%)</span>
                                            <span className="font-mono text-white">{hs.escala ?? 1.0}</span>
                                          </div>
                                          <input 
                                            type="range"
                                            min="0.2"
                                            max="5.0"
                                            step="0.1"
                                            value={hs.escala ?? 1.0}
                                            onChange={(e) => handleScaleChange(index, e.target.value)}
                                            className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                          />
                                        </div>

                                        {/* Checkboxes Escala al Hacer Zoom y Sombra */}
                                        <div className="grid grid-cols-2 gap-2 pt-1 select-none">
                                          <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                            <input
                                              type="checkbox"
                                              checked={hs.escalaZoom !== false}
                                              onChange={(e) => {
                                                const newHotspots = [...activeScene.hotspots];
                                                newHotspots[index].escalaZoom = e.target.checked;
                                                const updated = {
                                                  ...scenes,
                                                  [activeSceneKey]: {
                                                    ...activeScene,
                                                    hotspots: newHotspots
                                                  }
                                                };
                                                saveToLocal(updated);
                                              }}
                                              className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                            />
                                            <span>Escala Zoom</span>
                                          </label>

                                          <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                            <input
                                              type="checkbox"
                                              checked={hs.sombra ?? true}
                                              onChange={(e) => {
                                                const newHotspots = [...activeScene.hotspots];
                                                newHotspots[index].sombra = e.target.checked;
                                                const updated = {
                                                  ...scenes,
                                                  [activeSceneKey]: {
                                                    ...activeScene,
                                                    hotspots: newHotspots
                                                  }
                                                };
                                                saveToLocal(updated);
                                              }}
                                              className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                            />
                                            <span>Sombra</span>
                                          </label>
                                        </div>

                                        {/* Inclinación en el Espacio */}
                                        <div className="space-y-2 pt-2 border-t border-white/5">
                                          <span className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Inclinación en el Espacio</span>
                                          
                                          {/* Inclinación Eje X */}
                                          <div className={`space-y-1 ${(hs.posicionTipo === 'muro') ? 'opacity-40 pointer-events-none' : ''}`}>
                                            <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                              <span>Inclinación Eje X</span>
                                              <div className="flex items-center gap-1.5">
                                                <input 
                                                  type="number"
                                                  min="-180"
                                                  max="180"
                                                  disabled={hs.posicionTipo === 'muro'}
                                                  value={hs.posicionTipo === 'muro' ? 0 : (hs.rotacion ?? 0)}
                                                  onChange={(e) => {
                                                    let val = parseInt(e.target.value);
                                                    if (isNaN(val)) val = 0;
                                                    val = Math.max(-180, Math.min(180, val));
                                                    const newHotspots = [...activeScene.hotspots];
                                                    newHotspots[index].rotacion = val;
                                                    const updated = {
                                                      ...scenes,
                                                      [activeSceneKey]: {
                                                        ...activeScene,
                                                        hotspots: newHotspots
                                                      }
                                                    };
                                                    saveToLocal(updated);
                                                  }}
                                                  className="w-14 bg-slate-950 border border-white/10 rounded px-1.5 py-0.5 text-center text-white font-mono text-[9px] outline-none focus:border-amber-400"
                                                />
                                                <span>°</span>
                                              </div>
                                            </div>
                                            <input 
                                              type="range"
                                              min="-180"
                                              max="180"
                                              disabled={hs.posicionTipo === 'muro'}
                                              value={hs.posicionTipo === 'muro' ? 0 : (hs.rotacion ?? 0)}
                                              onChange={(e) => {
                                                const newHotspots = [...activeScene.hotspots];
                                                newHotspots[index].rotacion = parseInt(e.target.value);
                                                const updated = {
                                                  ...scenes,
                                                  [activeSceneKey]: {
                                                    ...activeScene,
                                                    hotspots: newHotspots
                                                  }
                                                };
                                                saveToLocal(updated);
                                              }}
                                              className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                            />
                                          </div>

                                          {/* Inclinación Eje Y (Giro) */}
                                          <div className="space-y-1">
                                            <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                              <span>Inclinación Eje Y</span>
                                              <div className="flex items-center gap-1.5">
                                                <input 
                                                  type="number"
                                                  min="-180"
                                                  max="180"
                                                  value={hs.inclinacion ?? 0}
                                                  onChange={(e) => {
                                                    let val = parseInt(e.target.value);
                                                    if (isNaN(val)) val = 0;
                                                    val = Math.max(-180, Math.min(180, val));
                                                    const newHotspots = [...activeScene.hotspots];
                                                    newHotspots[index].inclinacion = val;
                                                    const updated = {
                                                      ...scenes,
                                                      [activeSceneKey]: {
                                                        ...activeScene,
                                                        hotspots: newHotspots
                                                      }
                                                    };
                                                    saveToLocal(updated);
                                                  }}
                                                  className="w-14 bg-slate-950 border border-white/10 rounded px-1.5 py-0.5 text-center text-white font-mono text-[9px] outline-none focus:border-amber-400"
                                                />
                                                <span>°</span>
                                              </div>
                                            </div>
                                            <input 
                                              type="range"
                                              min="-180"
                                              max="180"
                                              value={hs.inclinacion ?? 0}
                                              onChange={(e) => {
                                                const newHotspots = [...activeScene.hotspots];
                                                newHotspots[index].inclinacion = parseInt(e.target.value);
                                                const updated = {
                                                  ...scenes,
                                                  [activeSceneKey]: {
                                                    ...activeScene,
                                                    hotspots: newHotspots
                                                  }
                                                };
                                                saveToLocal(updated);
                                              }}
                                              className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                            />
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <>
                                {/* Orientación (2D, Piso, Muro) */}
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Orientación Espacial</label>
                                  <div className="flex gap-1 bg-slate-950 p-1 rounded-xl border border-white/5">
                                    {['2d', 'piso', 'muro'].map((mode) => (
                                      <button
                                        type="button"
                                        key={mode}
                                        onClick={() => {
                                          const newHotspots = [...activeScene.hotspots];
                                          newHotspots[index].posicionTipo = mode;
                                          if (mode === 'muro') {
                                            newHotspots[index].rotacion = 0;
                                          }
                                          const updated = {
                                            ...scenes,
                                            [activeSceneKey]: {
                                              ...activeScene,
                                              hotspots: newHotspots
                                            }
                                          };
                                          saveToLocal(updated);
                                        }}
                                        className={`flex-1 py-1 rounded-lg text-[9px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
                                          (hs.posicionTipo || '2d') === mode
                                            ? 'bg-amber-500 text-slate-950 shadow-md font-extrabold'
                                            : 'text-gray-400 hover:text-white hover:bg-white/5'
                                        }`}
                                      >
                                        {mode === '2d' ? '2D' : mode === 'piso' ? 'PISO' : 'MURO'}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                {/* Transparencia */}
                                <div className="space-y-1">
                                  <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                    <span>Transparencia</span>
                                    <span className="font-mono text-white">{hs.opacidad ?? 1.0}</span>
                                  </div>
                                  <input 
                                    type="range"
                                    min="0.1"
                                    max="1.0"
                                    step="0.1"
                                    value={hs.opacidad ?? 1.0}
                                    onChange={(e) => handleOpacityChange(index, e.target.value)}
                                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                  />
                                </div>

                                {/* Escala */}
                                <div className="space-y-1">
                                  <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                    <span>Escala ({Math.round((hs.escala ?? 1.0) * 100)}%)</span>
                                    <span className="font-mono text-white">{hs.escala ?? 1.0}</span>
                                  </div>
                                  <input 
                                    type="range"
                                    min="0.2"
                                    max="5.0"
                                    step="0.1"
                                    value={hs.escala ?? 1.0}
                                    onChange={(e) => handleScaleChange(index, e.target.value)}
                                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                  />
                                </div>

                                {/* Checkbox Escala al Hacer Zoom */}
                                <div className="pt-1 select-none">
                                  <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                    <input
                                      type="checkbox"
                                      checked={hs.escalaZoom !== false}
                                      onChange={(e) => {
                                        const newHotspots = [...activeScene.hotspots];
                                        newHotspots[index].escalaZoom = e.target.checked;
                                        const updated = {
                                          ...scenes,
                                          [activeSceneKey]: {
                                            ...activeScene,
                                            hotspots: newHotspots
                                          }
                                        };
                                        saveToLocal(updated);
                                      }}
                                      className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                    />
                                    <span>Escala al hacer zoom</span>
                                  </label>
                                </div>

                                {/* Checkbox Sombra */}
                                <div className="pt-1 select-none">
                                  <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                    <input
                                      type="checkbox"
                                      checked={hs.sombra ?? true}
                                      onChange={(e) => {
                                        const newHotspots = [...activeScene.hotspots];
                                        newHotspots[index].sombra = e.target.checked;
                                        const updated = {
                                          ...scenes,
                                          [activeSceneKey]: {
                                            ...activeScene,
                                            hotspots: newHotspots
                                          }
                                        };
                                        saveToLocal(updated);
                                      }}
                                      className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                    />
                                    <span>Activar Sombra</span>
                                  </label>
                                </div>

                                {/* Fondo Transparente para Imágenes */}
                                {itemTipo === 'imagen' && (
                                  <div className="pt-1 select-none">
                                    <label className="flex items-center gap-2 cursor-pointer text-[9px] font-bold uppercase tracking-wider text-gray-400">
                                      <input
                                        type="checkbox"
                                        checked={hs.fondoTransparente ?? false}
                                        onChange={(e) => {
                                          const newHotspots = [...activeScene.hotspots];
                                          newHotspots[index].fondoTransparente = e.target.checked;
                                          const updated = {
                                            ...scenes,
                                            [activeSceneKey]: {
                                              ...activeScene,
                                              hotspots: newHotspots
                                            }
                                          };
                                          saveToLocal(updated, true);
                                        }}
                                        className="w-3.5 h-3.5 rounded border-white/10 text-amber-500 bg-slate-950 accent-amber-500 cursor-pointer"
                                      />
                                      <span>Fondo Transparente</span>
                                    </label>
                                  </div>
                                )}

                                {/* Inclinación en el Espacio */}
                                <div className="space-y-2.5 pt-3 border-t border-white/5">
                                  <span className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Inclinación en el Espacio</span>
                                  
                                  {/* Inclinación Eje X */}
                                  <div className={`space-y-1 ${(hs.posicionTipo === 'muro') ? 'opacity-40 pointer-events-none' : ''}`}>
                                    <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                      <span>Inclinación Eje X {(hs.posicionTipo === 'muro') && <span className="text-amber-500 font-mono text-[8px]">(Fijo a 0°)</span>}</span>
                                      <div className="flex items-center gap-1.5">
                                        <input 
                                          type="number"
                                          min="-180"
                                          max="180"
                                          disabled={hs.posicionTipo === 'muro'}
                                          value={hs.posicionTipo === 'muro' ? 0 : (hs.rotacion ?? 0)}
                                          onChange={(e) => {
                                            let val = parseInt(e.target.value);
                                            if (isNaN(val)) val = 0;
                                            val = Math.max(-180, Math.min(180, val));
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].rotacion = val;
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated);
                                          }}
                                          className="w-14 bg-slate-950 border border-white/10 rounded px-1.5 py-0.5 text-center text-white font-mono text-[9px] outline-none focus:border-amber-400"
                                        />
                                        <span>°</span>
                                      </div>
                                    </div>
                                    <input 
                                      type="range"
                                      min="-180"
                                      max="180"
                                      disabled={hs.posicionTipo === 'muro'}
                                      value={hs.posicionTipo === 'muro' ? 0 : (hs.rotacion ?? 0)}
                                      onChange={(e) => {
                                        const newHotspots = [...activeScene.hotspots];
                                        newHotspots[index].rotacion = parseInt(e.target.value);
                                        const updated = {
                                          ...scenes,
                                          [activeSceneKey]: {
                                            ...activeScene,
                                            hotspots: newHotspots
                                          }
                                        };
                                        saveToLocal(updated);
                                      }}
                                      className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                    />
                                  </div>

                                  {/* Inclinación Eje Y */}
                                  <div className="space-y-1">
                                    <div className="flex justify-between items-center text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                                      <span>Inclinación Eje Y (Giro)</span>
                                      <div className="flex items-center gap-1.5">
                                        <input 
                                          type="number"
                                          min="-180"
                                          max="180"
                                          value={hs.inclinacion ?? 0}
                                          onChange={(e) => {
                                            let val = parseInt(e.target.value);
                                            if (isNaN(val)) val = 0;
                                            val = Math.max(-180, Math.min(180, val));
                                            const newHotspots = [...activeScene.hotspots];
                                            newHotspots[index].inclinacion = val;
                                            const updated = {
                                              ...scenes,
                                              [activeSceneKey]: {
                                                ...activeScene,
                                                hotspots: newHotspots
                                              }
                                            };
                                            saveToLocal(updated);
                                          }}
                                          className="w-14 bg-slate-950 border border-white/10 rounded px-1.5 py-0.5 text-center text-white font-mono text-[9px] outline-none focus:border-amber-400"
                                        />
                                        <span>°</span>
                                      </div>
                                    </div>
                                    <input 
                                      type="range"
                                      min="-180"
                                      max="180"
                                      value={hs.inclinacion ?? 0}
                                      onChange={(e) => {
                                        const newHotspots = [...activeScene.hotspots];
                                        newHotspots[index].inclinacion = parseInt(e.target.value);
                                        const updated = {
                                          ...scenes,
                                          [activeSceneKey]: {
                                            ...activeScene,
                                            hotspots: newHotspots
                                          }
                                        };
                                        saveToLocal(updated);
                                      }}
                                      className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                    />
                                  </div>
                                </div>

                                  {/* Coordenadas Físicas */}
                                  <div className="space-y-1 pt-3 border-t border-white/5">
                                    <label className="text-[9px] font-bold text-gray-500 uppercase tracking-wider block">Coordenadas X, Y, Z</label>
                                    <div className="grid grid-cols-3 gap-1 font-mono text-[9px] text-center text-gray-400">
                                      <div className="bg-slate-950 px-1.5 py-1 rounded">X: {hs.posicion[0]}</div>
                                      <div className="bg-slate-950 px-1.5 py-1 rounded">Y: {hs.posicion[1]}</div>
                                      <div className="bg-slate-950 px-1.5 py-1 rounded">Z: {hs.posicion[2]}</div>
                                    </div>
                                  </div>
                                </>
                              )}
                              </div>
                            )}

                            {/* Botón de Eliminar siempre visible abajo para comodidad */}
                            <div className="pt-3 border-t border-white/5">
                              <button 
                                type="button"
                                onClick={() => handleDeleteHotspot(index)}
                                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 w-full transition-colors cursor-pointer text-xs font-semibold"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Eliminar Elemento</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

          </div>

        </div>

      </div>

      {/* Modal interactiva de Galería del Proyecto */}
      <ProjectImageSelectorModal
        isOpen={imageSelectorOpen}
        onClose={() => setImageSelectorOpen(false)}
        onSelect={handleSelectProjectImage}
        tourId={tourId}
        imageSelectorMode={imageSelectorMode}
      />

      {/* Modal Personalizado de Renombrado de Imagen */}
      {renameModalOpen && (
        <div 
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-fade-in"
          onClick={() => {
            setRenameModalOpen(false);
            setRenameTargetKey(null);
          }}
        >
          <div 
            className="bg-slate-900 border border-white/10 rounded-3xl w-full max-w-sm flex flex-col shadow-2xl overflow-hidden p-6 gap-4 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400">
                <Type className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-white font-bold text-xs tracking-wide uppercase">
                  Renombrar Imagen
                </h3>
                <p className="text-[10px] text-gray-500 mt-0.5">
                  Modifica el nombre de visualización en el editor
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[9px] font-bold text-gray-400 uppercase tracking-wider block">Nuevo Nombre de la Imagen</label>
              <input
                type="text"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleRenameConfirm();
                  } else if (e.key === 'Escape') {
                    setRenameModalOpen(false);
                    setRenameTargetKey(null);
                  }
                }}
                className="w-full bg-slate-950 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white outline-none focus:border-amber-400 font-semibold"
                placeholder="ej: Sala Principal"
              />
            </div>

            <div className="flex gap-2 justify-end pt-1">
              <button 
                onClick={() => {
                  setRenameModalOpen(false);
                  setRenameTargetKey(null);
                }}
                className="bg-slate-950 hover:bg-white/5 border border-white/10 text-gray-300 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                Cancelar
              </button>

              <button
                disabled={renameValue.trim() === ''}
                onClick={handleRenameConfirm}
                className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold px-5 py-2.5 rounded-xl text-xs uppercase tracking-wider transition-all disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
