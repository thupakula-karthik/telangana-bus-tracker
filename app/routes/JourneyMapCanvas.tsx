
"use client";

import {
  CircleMarker,
  MapContainer,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import { useEffect } from "react";
import "leaflet/dist/leaflet.css";

export type JourneyPoint = {
  latitude: number;
  longitude: number;
};

export type JourneyBus = {
  bus: {
    id: string;
    busNumber: string;
    latitude: number;
    longitude: number;
    bearing: number;
    speed: number;
    serviceType: string;
    category: string;
    depot: string;
    lastUpdated: string;
    gpsFreshness: string;
    gpsAgeMinutes: number | null;
    routeNumber?: string | null;
    routeName?: string | null;
  };
  shapeId: string;
  coordinates: JourneyPoint[];
  routeDistanceMeters: number;
};

type Props = {
  pickup: JourneyPoint;
  destination: JourneyPoint;
  buses: JourneyBus[];
};

function FitJourneyBounds({ pickup, destination, buses }: Props) {
  const map = useMap();

  useEffect(() => {
    const positions: [number, number][] = [
      [pickup.latitude, pickup.longitude],
      [destination.latitude, destination.longitude],
    ];

    buses.forEach(({ bus }) => {
      positions.push([bus.latitude, bus.longitude]);
    });

    map.fitBounds(positions, {
      padding: [40, 40],
      maxZoom: 15,
    });
  }, [map, pickup.latitude, pickup.longitude, destination.latitude, destination.longitude, buses]);

  return null;
}

export default function JourneyMapCanvas({
  pickup,
  destination,
  buses,
}: Props) {
  const center: [number, number] = [
    (pickup.latitude + destination.latitude) / 2,
    (pickup.longitude + destination.longitude) / 2,
  ];

  // Draw every distinct GTFS route shape represented by matching buses.
  const routes = Array.from(
    new Map(
      buses.map((item) => [item.shapeId, item.coordinates])
    ).entries()
  );

  return (
    <div className="h-[430px] w-full overflow-hidden rounded-2xl border border-slate-200">
      <MapContainer
        center={center}
        zoom={12}
        scrollWheelZoom
        className="h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {routes.map(([shapeId, coordinates]) => (
          <Polyline
            key={shapeId}
            positions={coordinates.map(
              (point) =>
                [point.latitude, point.longitude] as [number, number]
            )}
            pathOptions={{
              color: "#2563eb",
              weight: 5,
              opacity: 0.65,
            }}
          />
        ))}

        <CircleMarker
          center={[pickup.latitude, pickup.longitude]}
          radius={10}
          pathOptions={{
            color: "#ffffff",
            weight: 3,
            fillColor: "#16a34a",
            fillOpacity: 1,
          }}
        >
          <Popup>
            <strong>Pickup location</strong>
          </Popup>
        </CircleMarker>

        <CircleMarker
          center={[destination.latitude, destination.longitude]}
          radius={10}
          pathOptions={{
            color: "#ffffff",
            weight: 3,
            fillColor: "#dc2626",
            fillOpacity: 1,
          }}
        >
          <Popup>
            <strong>Destination</strong>
          </Popup>
        </CircleMarker>

        {buses.map((item) => (
          <CircleMarker
            key={item.bus.id}
            center={[item.bus.latitude, item.bus.longitude]}
            radius={9}
            pathOptions={{
              color: "#ffffff",
              weight: 2,
              fillColor: "#f59e0b",
              fillOpacity: 1,
            }}
          >
            <Popup>
              <div className="min-w-44 space-y-1">
                <strong className="text-base">
                  {item.bus.busNumber}
                </strong>
                <p>{item.bus.serviceType}</p>
                <p>
                  Speed: <strong>{item.bus.speed.toFixed(1)} km/h</strong>
                </p>
                <p>
                  GPS direction: {Math.round(item.bus.bearing)}°
                </p>
                <p>GPS: {item.bus.gpsFreshness}</p>
                <p>Route distance: {item.routeDistanceMeters} m</p>
              </div>
            </Popup>
          </CircleMarker>
        ))}

        <FitJourneyBounds
          pickup={pickup}
          destination={destination}
          buses={buses}
        />
      </MapContainer>
    </div>
  );
}
