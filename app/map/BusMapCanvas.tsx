
"use client";

import { useEffect, useMemo } from "react";
import * as L from "leaflet";
import {
  CircleMarker,
  MapContainer,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";

import "leaflet/dist/leaflet.css";

type LiveBus = {
  id: string | number;
  busNumber: string;
  latitude: number;
  longitude: number;
  speed?: number | null;
  bearing?: number | null;
  category?: string;
  serviceType?: string;
  depot?: string;
  gpsStatus?: string;
  lastUpdated?: string;
  timestamp?: number | null;
};

type UserLocation = {
  latitude: number;
  longitude: number;
};

type Props = {
  buses: LiveBus[];
  userLocation: UserLocation | null;
  center: [number, number];
  zoom: number;
};

function MapCenter({
  center,
  zoom,
}: {
  center: [number, number];
  zoom: number;
}) {
  const map = useMap();

  useEffect(() => {
    map.setView(center, zoom);
  }, [map, center[0], center[1], zoom]);

  return null;
}

export default function BusMapCanvas({
  buses,
  userLocation,
  center,
  zoom,
}: Props) {
  const canvasRenderer = useMemo(
    () => L.canvas({ padding: 0.5 }),
    []
  );

  return (
    <div className="h-[620px] w-full overflow-hidden rounded-lg">
      <MapContainer
        center={center}
        zoom={zoom}
        scrollWheelZoom
        preferCanvas
        className="h-full w-full"
      >
        <MapCenter center={center} zoom={zoom} />

        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {userLocation && (
          <CircleMarker
            center={[
              userLocation.latitude,
              userLocation.longitude,
            ]}
            radius={9}
            renderer={canvasRenderer}
            pathOptions={{
              color: "#1d4ed8",
              fillColor: "#3b82f6",
              fillOpacity: 1,
              weight: 3,
            }}
          >
            <Popup>
              <strong>Your current location</strong>
              <br />
              {userLocation.latitude.toFixed(6)},{" "}
              {userLocation.longitude.toFixed(6)}
            </Popup>
          </CircleMarker>
        )}

        {buses.map((bus) => {
          const recent =
            String(bus.gpsStatus ?? "").toLowerCase() === "recent";

          const category = bus.category || bus.serviceType || "Unknown";

          return (
            <CircleMarker
              key={`${bus.id}-${bus.busNumber}`}
              center={[bus.latitude, bus.longitude]}
              radius={5}
              renderer={canvasRenderer}
              pathOptions={{
                color: recent ? "#15803d" : "#64748b",
                fillColor: recent ? "#22c55e" : "#94a3b8",
                fillOpacity: 0.9,
                weight: 1,
              }}
            >
              <Popup>
                <div className="min-w-[190px] space-y-1">
                  <strong className="text-base">
                    {bus.busNumber}
                  </strong>

                  <p>
                    Category: {category}
                  </p>

                  <p>
                    Speed:{" "}
                    {typeof bus.speed === "number"
                      ? `${bus.speed} km/h`
                      : "Unavailable"}
                  </p>

                  <p>
                    GPS status: {bus.gpsStatus || "Unknown"}
                  </p>

                  {bus.depot && (
                    <p>Depot: {bus.depot}</p>
                  )}

                  <p className="text-xs">
                    {bus.latitude.toFixed(6)},{" "}
                    {bus.longitude.toFixed(6)}
                  </p>

                  <a
                    href={`/bus/${encodeURIComponent(bus.busNumber)}`}
                    className="mt-2 inline-block font-semibold text-blue-700 underline"
                  >
                    View bus details
                  </a>

                  <a
                    href={`https://www.google.com/maps?q=${bus.latitude},${bus.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="block font-semibold text-blue-700 underline"
                  >
                    Open Google Maps
                  </a>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>
    </div>
  );
}
