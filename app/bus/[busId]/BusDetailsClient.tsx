"use client";

import { useEffect, useState } from "react";

const REFRESH_INTERVAL = 10000;
import dynamic from "next/dynamic";

const BusJourneyMap = dynamic(
  () => import("./BusJourneyMap"),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-xl bg-slate-100 p-8 text-center text-slate-600">
        Loading journey map...
      </div>
    ),
  }
);

type LiveBus = {
  busNumber?: string;
  category?: string;
  serviceType?: string;
  speed?: number;
  lat?: number;
  lon?: number;
  latitude?: number;
  longitude?: number;
  gpsStatus?: string;
  lastUpdated?: string;
};

type BusApiResponse = {
  success: boolean;
  buses?: LiveBus[];
  error?: string;
};

type UpcomingStop = {
  stopSequence: number | null;
  stopId: string;
  stopName: string | null;
  latitude: number | null;
  longitude: number | null;
  arrivalTime: string | null;
  arrivalTimeUnix: number | null;
  delaySeconds: number | null;
  scheduleRelationship?: string | null;
};

type StopsApiResponse = {
  success: boolean;
  busNumber?: string;
  tripId?: string | null;
  routeId?: string | null;
  totalStops?: number;
  matchedStopNames?: number;
  stops?: UpcomingStop[];
  error?: string;
};

type RouteCoordinate = {
  latitude: number;
  longitude: number;
  sequence: number;
};

type ShapeApiResponse = {
  success: boolean;
  tripId?: string;
  shapeId?: string;
  totalPoints?: number;
  coordinates?: RouteCoordinate[];
  error?: string;
};

export default function BusDetailsClient({
  busId,
}: {
  busId: string;
}) {
  const [bus, setBus] = useState<LiveBus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);

  const [stops, setStops] = useState<UpcomingStop[]>([]);
  const [stopsLoading, setStopsLoading] = useState(true);
  const [stopsError, setStopsError] = useState("");

  const [tripId, setTripId] = useState<string | null>(null);
  const [routeId, setRouteId] = useState<string | null>(null);

  const [routeCoordinates, setRouteCoordinates] = useState<
    RouteCoordinate[]
  >([]);
  const [shapeId, setShapeId] = useState<string | null>(null);
  const [shapeLoading, setShapeLoading] = useState(false);
  const [shapeError, setShapeError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadBus() {
      try {
        const response = await fetch("/api/buses", {
          cache: "no-store",
        });

        if (!response.ok) {
          throw new Error("Unable to connect to the live bus feed.");
        }

        const data: BusApiResponse = await response.json();

        if (!data.success || !Array.isArray(data.buses)) {
          throw new Error(
            data.error || "Live bus data is unavailable."
          );
        }

        const requestedNumber = busId
          .replace(/\s/g, "")
          .toUpperCase();

        const matchedBus = data.buses.find(
          (item) =>
            (item.busNumber || "")
              .replace(/\s/g, "")
              .toUpperCase() === requestedNumber
        );

        if (!active) return;

        setBus(matchedBus || null);
        setError("");
      } catch (err) {
        if (!active) return;

        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong while loading bus details."
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    async function loadStopsAndShape() {
      try {
        const response = await fetch(
          `/api/bus-stops/${encodeURIComponent(busId)}`,
          { cache: "no-store" }
        );

        const data: StopsApiResponse = await response.json();

        if (!active) return;

        if (!response.ok || !data.success) {
          setStops([]);
          setTripId(null);
          setRouteId(null);
          setRouteCoordinates([]);
          setShapeId(null);
          setShapeError("");

          setStopsError(
            data.error ||
              "Upcoming stop information is not available."
          );

          return;
        }

        setStops(data.stops || []);
        setTripId(data.tripId || null);
        setRouteId(data.routeId || null);
        setStopsError("");

        if (!data.tripId) {
          setRouteCoordinates([]);
          setShapeId(null);
          setShapeError("A matching live trip ID is not available.");
          return;
        }

        setShapeLoading(true);

        try {
          const shapeResponse = await fetch(
            `/api/bus-shape/${encodeURIComponent(data.tripId)}`,
            { cache: "no-store" }
          );

          const shapeData: ShapeApiResponse =
            await shapeResponse.json();

          if (!active) return;

          if (
            !shapeResponse.ok ||
            !shapeData.success ||
            !Array.isArray(shapeData.coordinates)
          ) {
            setRouteCoordinates([]);
            setShapeId(null);
            setShapeError(
              shapeData.error ||
                "The route geometry is not available."
            );
          } else {
            setRouteCoordinates(shapeData.coordinates);
            setShapeId(shapeData.shapeId || null);
            setShapeError("");
          }
        } catch {
          if (!active) return;

          setRouteCoordinates([]);
          setShapeId(null);
          setShapeError("Unable to load the scheduled route geometry.");
        } finally {
          if (active) setShapeLoading(false);
        }
      } catch (err) {
        if (!active) return;

        setStops([]);
        setTripId(null);
        setRouteId(null);
        setRouteCoordinates([]);
        setShapeId(null);

        setStopsError(
          err instanceof Error
            ? err.message
            : "Unable to load upcoming stops."
        );
      } finally {
        if (active) setStopsLoading(false);
      }
    }

    let refreshInProgress = false;

    async function refreshAll() {
      if (!active || refreshInProgress) return;

      refreshInProgress = true;
      setRefreshing(true);

      try {
        await Promise.all([loadBus(), loadStopsAndShape()]);

        if (active) {
          setLastRefreshed(new Date());
        }
      } finally {
        refreshInProgress = false;

        if (active) {
          setRefreshing(false);
        }
      }
    }

    void refreshAll();

    const interval = window.setInterval(() => {
      void refreshAll();
    }, REFRESH_INTERVAL);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [busId]);

  function formatUpdated(value?: string) {
    if (!value) return "Not available";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "Not available";
    }

    return date.toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "medium",
      timeZone: "Asia/Kolkata",
    });
  }

  function formatArrival(value?: string | null) {
    if (!value) return "Arrival time unavailable";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "Arrival time unavailable";
    }

    return date.toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    });
  }

  function formatDelay(delay?: number | null) {
    if (
      typeof delay !== "number" ||
      !Number.isFinite(delay)
    ) {
      return "Delay information unavailable";
    }

    if (delay === 0) return "On schedule";

    const minutes = Math.round(Math.abs(delay) / 60);

    return delay > 0
      ? `${minutes} min late`
      : `${minutes} min early`;
  }

  const latitude = bus?.latitude ?? bus?.lat;
  const longitude = bus?.longitude ?? bus?.lon;

  const hasCoordinates =
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180;

  const gpsIsRecent =
    (bus?.gpsStatus || "").toLowerCase() === "recent";

  return (
    <main className="min-h-screen bg-slate-50 p-5 md:p-8">
      <div className="mx-auto max-w-5xl">
        <a href="/" className="text-blue-600 hover:underline">
          â† Back to Home
        </a>

        <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm md:p-8">
          <p className="text-sm font-bold uppercase tracking-wider text-green-600">
            Telangana Bus Tracker
          </p>

          <h1 className="mt-2 text-3xl font-bold text-slate-900">
            Bus Details
          </h1>

          <p className="mt-3 text-lg text-slate-600">
            Bus Number:
            <span className="ml-2 font-bold text-blue-700">
              {busId}
            </span>
          </p>

          {loading && (
            <div className="mt-8 rounded-xl bg-blue-50 p-6">
              Loading live bus information...
            </div>
          )}

          {!loading && error && (
            <div className="mt-8 rounded-xl border border-red-200 bg-red-50 p-6">
              <h2 className="font-bold text-red-700">
                Live data unavailable
              </h2>
              <p className="mt-2 text-sm text-red-600">
                {error}
              </p>
            </div>
          )}

          {!loading && !error && !bus && (
            <div className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-6">
              <h2 className="text-xl font-bold text-amber-800">
                Bus not found in the current live feed
              </h2>
              <p className="mt-3 text-sm text-amber-700">
                We could not find {busId} in the available vehicle
                records. The bus may not currently be included
                in the feed. This does not confirm that the bus
                service does not exist.
              </p>
            </div>
          )}

          {!loading && !error && bus && (
            <>
              <section className="mt-8 rounded-xl bg-blue-50 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-semibold text-slate-900">
                    Live Bus Tracking
                  </h2>

                  <span
                    className={`rounded-full px-3 py-1 text-sm font-bold ${
                      gpsIsRecent
                        ? "bg-green-100 text-green-700"
                        : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {bus.gpsStatus || "GPS status unavailable"}
                  </span>
                </div>

                <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-lg bg-white p-4">
                    <p className="text-xs font-semibold text-slate-500">
                      BUS CATEGORY
                    </p>
                    <p className="mt-2 font-bold text-slate-900">
                      {bus.category ||
                        bus.serviceType ||
                        "Not available"}
                    </p>
                  </div>

                  <div className="rounded-lg bg-white p-4">
                    <p className="text-xs font-semibold text-slate-500">
                      SPEED
                    </p>
                    <p className="mt-2 font-bold text-slate-900">
                      {typeof bus.speed === "number"
                        ? `${bus.speed} km/h`
                        : "Not available"}
                    </p>
                  </div>

                  <div className="rounded-lg bg-white p-4 sm:col-span-2">
                    <p className="text-xs font-semibold text-slate-500">
                      LAST GPS UPDATE
                    </p>
                    <p className="mt-2 font-bold text-slate-900">
                      {formatUpdated(bus.lastUpdated)}
                    </p>
                  </div>
                </div>

                <div className="mt-5 rounded-lg bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">
                    GPS COORDINATES
                  </p>

                  {hasCoordinates ? (
                    <>
                      <p className="mt-2 font-bold text-slate-900">
                        {latitude!.toFixed(6)},{" "}
                        {longitude!.toFixed(6)}
                      </p>

                      <a
                        href={`https://www.google.com/maps?q=${latitude},${longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-4 inline-block rounded-lg bg-green-600 px-5 py-3 font-semibold text-white hover:bg-green-700"
                      >
                        View Bus on Google Maps â†’
                      </a>
                    </>
                  ) : (
                    <p className="mt-2 text-slate-500">
                      GPS coordinates are not available for this record.
                    </p>
                  )}
                </div>

                <p className="mt-4 text-xs leading-relaxed text-slate-500">
                  GPS information is based on the available vehicle
                  feed. A recent GPS update does not guarantee that
                  the bus is currently operating a passenger trip.
                </p>
              </section>

              <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-xl font-semibold text-slate-900">
                  Live Journey Map
                </h2>

                <p className="mt-2 text-sm text-slate-500">
                  Live GPS position, available trip stops and the
                  scheduled GTFS route geometry when available.
                </p>

                <div className="mt-5">
                  <BusJourneyMap
                    busNumber={busId}
                    busLatitude={
                      hasCoordinates ? latitude! : null
                    }
                    busLongitude={
                      hasCoordinates ? longitude! : null
                    }
                    speed={bus.speed}
                    stops={stops}
                    routeCoordinates={routeCoordinates}
                  />
                </div>

                <div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm">
                  {shapeLoading && (
                    <p className="text-slate-600">
                      Loading scheduled route geometry...
                    </p>
                  )}

                  {!shapeLoading && routeCoordinates.length > 0 && (
                    <div className="text-green-700">
                      <p className="font-semibold">
                        Scheduled route loaded successfully.
                      </p>
                      <p className="mt-1 text-xs">
                        Shape ID: {shapeId || "Available"} Â·{" "}
                        {routeCoordinates.length} route points
                      </p>
                    </div>
                  )}

                  {!shapeLoading &&
                    routeCoordinates.length === 0 && (
                      <p className="text-amber-700">
                        {shapeError ||
                          "Scheduled route geometry is not available for this trip."}
                      </p>
                    )}

                  <p className="mt-2 text-xs text-slate-500">
                    The blue line represents the scheduled GTFS route.
                    It is not a recorded historical GPS trail.
                  </p>
                </div>
              </section>

              <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-semibold text-slate-900">
                    Available Trip Stops
                  </h2>

                  <span className="rounded-full bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-700">
                    {stops.length} stops
                  </span>
                </div>

                <p className="mt-2 text-xs text-slate-500">
                  Arrival times are displayed in Indian Standard
                  Time (IST). These are the stop updates currently
                  supplied by the live trip feed.
                </p>

                {stopsLoading && (
                  <div className="mt-5 rounded-lg bg-blue-50 p-4">
                    Loading trip stops...
                  </div>
                )}

                {!stopsLoading && stopsError && (
                  <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4">
                    <p className="font-semibold text-amber-800">
                      Trip information unavailable
                    </p>
                    <p className="mt-2 text-sm text-amber-700">
                      {stopsError}
                    </p>
                    <p className="mt-2 text-xs text-amber-700">
                      Live GPS tracking may still be available.
                      Stop information will appear when a matching
                      trip update is provided by the feed.
                    </p>
                  </div>
                )}

                {!stopsLoading &&
                  !stopsError &&
                  stops.length === 0 && (
                    <div className="mt-5 rounded-lg bg-slate-50 p-4">
                      No trip stop records are currently available.
                    </div>
                  )}

                {!stopsLoading &&
                  !stopsError &&
                  stops.length > 0 && (
                    <>
                      <div className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                        {tripId && (
                          <p>
                            <strong>Trip ID:</strong> {tripId}
                          </p>
                        )}

                        {routeId && (
                          <p className="mt-1">
                            <strong>Route ID:</strong> {routeId}
                          </p>
                        )}
                      </div>

                      <div className="mt-5 space-y-4">
                        {stops.map((stop, index) => (
                          <div
                            key={`${stop.stopId}-${stop.stopSequence ?? index}`}
                            className="rounded-xl border border-slate-200 p-4"
                          >
                            <div className="flex gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 font-bold text-blue-700">
                                {stop.stopSequence ?? index + 1}
                              </div>

                              <div className="min-w-0 flex-1">
                                <h3 className="font-bold text-slate-900">
                                  {stop.stopName ||
                                    "Stop name unavailable"}
                                </h3>

                                <p className="mt-1 text-xs text-slate-500">
                                  Stop ID: {stop.stopId}
                                </p>

                                <p className="mt-3 text-sm font-semibold text-slate-800">
                                  Arrival:{" "}
                                  {formatArrival(stop.arrivalTime)}
                                </p>

                                <p
                                  className={`mt-2 inline-block rounded-full px-3 py-1 text-xs font-bold ${
                                    typeof stop.delaySeconds !==
                                    "number"
                                      ? "bg-slate-100 text-slate-600"
                                      : stop.delaySeconds > 0
                                        ? "bg-red-100 text-red-700"
                                        : stop.delaySeconds < 0
                                          ? "bg-green-100 text-green-700"
                                          : "bg-blue-100 text-blue-700"
                                  }`}
                                >
                                  {formatDelay(stop.delaySeconds)}
                                </p>

                                {typeof stop.latitude === "number" &&
                                  typeof stop.longitude === "number" && (
                                    <div>
                                      <a
                                        href={`https://www.google.com/maps?q=${stop.latitude},${stop.longitude}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="mt-3 inline-block text-sm font-semibold text-blue-600 hover:underline"
                                      >
                                        View stop on Google Maps â†’
                                      </a>
                                    </div>
                                  )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
              </section>
            </>
          )}

          <p className="mt-6 text-center text-xs text-slate-400">
            Independent passenger information platform. Not affiliated
            with TGSRTC. Bus information refreshes automatically
            every 10 seconds. {refreshing ? 'Refreshing now...' : 'Latest check: ' + (lastRefreshed ? lastRefreshed.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'Waiting for first refresh')}
          </p>
        </div>
      </div>
    </main>
  );
}