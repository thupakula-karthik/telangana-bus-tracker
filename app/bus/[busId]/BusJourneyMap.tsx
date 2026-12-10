"use client";

import { useEffect, useMemo, useRef } from "react";
import {
  CircleMarker,
  MapContainer,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";

type JourneyStop = {
  stopSequence: number | null;
  stopId: string;
  stopName: string | null;
  latitude: number | null;
  longitude: number | null;
  arrivalTime: string | null;
  delaySeconds: number | null;
};

type RouteCoordinate = {
  latitude: number;
  longitude: number;
  sequence: number;
};

type BusJourneyMapProps = {
  busNumber: string;
  busLatitude: number | null;
  busLongitude: number | null;
  speed?: number;
  stops: JourneyStop[];
  routeCoordinates: RouteCoordinate[];
};

type MapPoint = {
  latitude: number;
  longitude: number;
};

function MapView({ points }: { points: MapPoint[] }) {
  const map = useMap();
  const hasFittedInitialView = useRef(false);

  useEffect(() => {
    if (hasFittedInitialView.current || points.length === 0) return;

    if (points.length > 1) {
      map.fitBounds(
        points.map(
          (point) =>
            [point.latitude, point.longitude] as [number, number]
        ),
        {
          padding: [35, 35],
          maxZoom: 13,
        }
      );
    } else if (points.length === 1) {
      map.setView(
        [points[0].latitude, points[0].longitude],
        13
      );
    }

    hasFittedInitialView.current = true;
  }, [map, points]);

  return null;
}

export default function BusJourneyMap({
  busNumber,
  busLatitude,
  busLongitude,
  speed,
  stops,
  routeCoordinates,
}: BusJourneyMapProps) {
  const hasBusPosition =
    typeof busLatitude === "number" &&
    typeof busLongitude === "number" &&
    Number.isFinite(busLatitude) &&
    Number.isFinite(busLongitude) &&
    Math.abs(busLatitude) <= 90 &&
    Math.abs(busLongitude) <= 180;

  const validStops = useMemo(
    () =>
      stops.filter(
        (stop) =>
          typeof stop.latitude === "number" &&
          typeof stop.longitude === "number" &&
          Number.isFinite(stop.latitude) &&
          Number.isFinite(stop.longitude) &&
          Math.abs(stop.latitude) <= 90 &&
          Math.abs(stop.longitude) <= 180
      ),
    [stops]
  );

  const validRoute = useMemo(
    () =>
      routeCoordinates
        .filter(
          (point) =>
            Number.isFinite(point.latitude) &&
            Number.isFinite(point.longitude) &&
            Math.abs(point.latitude) <= 90 &&
            Math.abs(point.longitude) <= 180
        )
        .sort((a, b) => a.sequence - b.sequence),
    [routeCoordinates]
  );

  const points = useMemo(() => {
    const result: MapPoint[] = [];

    validRoute.forEach((point) => {
      result.push({
        latitude: point.latitude,
        longitude: point.longitude,
      });
    });

    if (hasBusPosition) {
      result.push({
        latitude: busLatitude!,
        longitude: busLongitude!,
      });
    }

    validStops.forEach((stop) => {
      result.push({
        latitude: stop.latitude!,
        longitude: stop.longitude!,
      });
    });

    return result;
  }, [
    validRoute,
    hasBusPosition,
    busLatitude,
    busLongitude,
    validStops,
  ]);

  if (points.length === 0) {
    return (
      <div className="rounded-xl bg-slate-50 p-6 text-sm text-slate-600">
        Map coordinates are not available for this bus or its journey.
      </div>
    );
  }

  const routePositions = validRoute.map(
    (point) =>
      [point.latitude, point.longitude] as [number, number]
  );

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200">
      <MapContainer
        center={[points[0].latitude, points[0].longitude]}
        zoom={8}
        scrollWheelZoom={true}
        style={{
          height: "430px",
          width: "100%",
        }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapView points={points} />

        {routePositions.length > 1 && (
          <Polyline
            positions={routePositions}
            pathOptions={{
              color: "#2563eb",
              weight: 5,
              opacity: 0.8,
            }}
          >
            <Popup>
              <strong>Scheduled GTFS route</strong>
              <br />
              {routePositions.length} route points
            </Popup>
          </Polyline>
        )}

        {hasBusPosition && (
          <CircleMarker
            center={[busLatitude!, busLongitude!]}
            radius={11}
            pathOptions={{
              color: "#1d4ed8",
              fillColor: "#3b82f6",
              fillOpacity: 1,
              weight: 3,
            }}
          >
            <Popup>
              <strong>Live Bus: {busNumber}</strong>
              <br />
              Current GPS position
              <br />
              {typeof speed === "number"
                ? `Speed: ${speed} km/h`
                : "Speed unavailable"}
            </Popup>
          </CircleMarker>
        )}

        {validStops.map((stop, index) => (
          <CircleMarker
            key={`${stop.stopId}-${stop.stopSequence ?? index}`}
            center={[stop.latitude!, stop.longitude!]}
            radius={7}
            pathOptions={{
              color: "#047857",
              fillColor: "#10b981",
              fillOpacity: 0.9,
              weight: 2,
            }}
          >
            <Popup>
              <strong>
                {stop.stopName || "Stop name unavailable"}
              </strong>
              <br />
              Stop {stop.stopSequence ?? index + 1}
              <br />
              Stop ID: {stop.stopId}
              <br />
              {stop.arrivalTime
                ? `Arrival: ${new Date(
                    stop.arrivalTime
                  ).toLocaleString("en-IN", {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "Asia/Kolkata",
                  })}`
                : "Arrival time unavailable"}
            </Popup>
          </CircleMarker>
        ))}
      </MapContainer>

      <div className="flex flex-wrap gap-5 bg-white px-4 py-3 text-xs text-slate-600">
        {hasBusPosition && (
          <span className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-blue-500" />
            Live bus position
          </span>
        )}

        {routePositions.length > 1 && (
          <span className="flex items-center gap-2">
            <span className="h-1 w-5 rounded bg-blue-600" />
            GTFS scheduled route
          </span>
        )}

        <span className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-emerald-500" />
          Available trip stops ({validStops.length})
        </span>
      </div>
    </div>
  );
}