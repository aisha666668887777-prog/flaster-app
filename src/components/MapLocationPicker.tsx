import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Loader2, MapPin, CheckCircle2 } from 'lucide-react';
import { Language } from '../types';

const DEFAULT_RAK_LAT = 25.7895;
const DEFAULT_RAK_LNG = 55.9432;

interface MapLocationPickerProps {
  lat: number;
  lng: number;
  onChange: (lat: number, lng: number) => void;
  lang?: Language;
  label?: string;
}

export const MapLocationPicker: React.FC<MapLocationPickerProps> = ({
  lat,
  lng,
  onChange,
  lang = 'ar',
  label,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [pinned, setPinned] = useState(
    Boolean(Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0))
  );

  const safeLat = Number.isFinite(lat) && lat !== 0 ? lat : DEFAULT_RAK_LAT;
  const safeLng = Number.isFinite(lng) && lng !== 0 ? lng : DEFAULT_RAK_LNG;
  const isAr = lang === 'ar';

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [safeLat, safeLng],
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const pinIcon = L.divIcon({
      className: 'flaster-map-pin',
      html: `<div style="width:34px;height:34px;border-radius:50% 50% 50% 0;background:#7A0C2E;border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.35);transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;"><div style="width:10px;height:10px;border-radius:50%;background:#fff;transform:rotate(45deg);"></div></div>`,
      iconSize: [34, 34],
      iconAnchor: [17, 34],
    });

    const marker = L.marker([safeLat, safeLng], { draggable: true, icon: pinIcon }).addTo(map);

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      onChange(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
      setPinned(true);
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      const nextLat = Number(e.latlng.lat.toFixed(6));
      const nextLng = Number(e.latlng.lng.toFixed(6));
      marker.setLatLng([nextLat, nextLng]);
      onChange(nextLat, nextLng);
      setPinned(true);
    });

    mapRef.current = map;
    markerRef.current = marker;

    // Ensure tiles render properly if mounted inside a modal
    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 220);

    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!mapRef.current || !markerRef.current) return;
    const current = markerRef.current.getLatLng();
    if (Math.abs(current.lat - safeLat) > 0.00001 || Math.abs(current.lng - safeLng) > 0.00001) {
      markerRef.current.setLatLng([safeLat, safeLng]);
      mapRef.current.panTo([safeLat, safeLng]);
    }
  }, [safeLat, safeLng]);

  const handleUseCurrentLocation = () => {
    setLocationError('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationError(
        isAr
          ? 'المتصفح لا يدعم تحديد الموقع تلقائياً. يرجى الضغط على الخريطة لتحديد الموقع.'
          : 'Your browser does not support GPS location. Please tap the map to drop the pin.'
      );
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        if (markerRef.current && mapRef.current) {
          markerRef.current.setLatLng([nextLat, nextLng]);
          mapRef.current.setView([nextLat, nextLng], 15);
        }
        onChange(nextLat, nextLng);
        setPinned(true);
        setLocating(false);
      },
      () => {
        setLocating(false);
        setLocationError(
          isAr
            ? 'تعذّر الوصول إلى موقعك الحالي. يمكنك الضغط مباشرة على الخريطة أو سحب الدبوس.'
            : 'Could not read your GPS location. Tap anywhere on the map or drag the pin.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
          <MapPin className="w-4 h-4 text-[#7A0C2E]" />
          <span>{label || (isAr ? 'حدد موقعك بالخريطة' : 'Pin location on map')}</span>
        </label>
        <button
          type="button"
          onClick={handleUseCurrentLocation}
          disabled={locating}
          className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-extrabold transition-colors cursor-pointer disabled:opacity-60"
        >
          {locating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Crosshair className="w-4 h-4" />
          )}
          <span>{isAr ? 'استخدم موقعي الحالي' : 'Use my current location'}</span>
        </button>
      </div>

      <div className="relative rounded-2xl overflow-hidden border-2 border-slate-200 shadow-inner bg-slate-100">
        <div ref={mapContainerRef} className="w-full h-56 sm:h-64 z-0" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1 font-semibold">
          <CheckCircle2 className={`w-3.5 h-3.5 ${pinned ? 'text-emerald-600' : 'text-slate-400'}`} />
          {isAr
            ? 'اضغط على أي مكان في الخريطة أو اسحب الدبوس لتحديد موقع المطعم بدقة'
            : 'Tap anywhere on the map or drag the pin to set the exact restaurant location'}
        </span>
        {pinned && (
          <span className="font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg">
            {isAr ? 'تم تحديد الموقع على الخريطة ✓' : 'Location pinned ✓'}
          </span>
        )}
      </div>

      {locationError && (
        <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          {locationError}
        </p>
      )}
    </div>
  );
};
