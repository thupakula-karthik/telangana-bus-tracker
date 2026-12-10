
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";

type LiveBus = {
  id: string | number;
  busNumber: string;
  latitude: number;
  longitude: number;
  speed?: number | null;
  bearing?: number | null;
  timestamp?: number | null;
  serviceType?: string;
  category?: string;
  depot?: string;
  electric?: boolean;
  lastUpdated?: string;
  gpsStatus?: string;
};

type UserLocation = {
  latitude: number;
  longitude: number;
};

type ApiResponse = {
  success: boolean;
  total?: number;
  totalBuses?: number;
  buses?: LiveBus[];
  fetchedAt?: string;
  error?: string;
};

const REFRESH_INTERVAL = 10000;

const BusMapCanvas = dynamic(() => import("./BusMapCanvas"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[620px] items-center justify-center rounded-xl bg-slate-100 text-slate-600">
      Loading live bus map...
    </div>
  ),
});

function distanceKm(
  latitude1: number,
  longitude1: number,
  latitude2: number,
  longitude2: number
) {
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const earthRadiusKm = 6371;

  const dLatitude = toRadians(latitude2 - latitude1);
  const dLongitude = toRadians(longitude2 - longitude1);

  const a =
    Math.sin(dLatitude / 2) ** 2 +
    Math.cos(toRadians(latitude1)) *
      Math.cos(toRadians(latitude2)) *
      Math.sin(dLongitude / 2) ** 2;

  return (
    earthRadiusKm *
    2 *
    Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  );
}

export default function MapPageClient() {
  const [buses, setBuses] = useState<LiveBus[]>([]);
  const [userLocation, setUserLocation] =
    useState<UserLocation | null>(null);

  const [mode, setMode] = useState<"all" | "nearby">("all");
  const [radius, setRadius] = useState("5");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All categories");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);
  const [error, setError] = useState("");
  const [locationMessage, setLocationMessage] = useState("");
  const [lastFetched, setLastFetched] = useState("");

  const requestInProgress = useRef(false);

  const fetchBuses = useCallback(async () => {
    if (requestInProgress.current) return;

    requestInProgress.current = true;

    if (buses.length > 0) {
      setRefreshing(true);
    }

    try {
      setError("");

      const response = await fetch("/api/buses", {
        cache: "no-store",
      });

      const data: ApiResponse = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to load live buses.");
      }

      const validBuses = (data.buses ?? [])
        .filter((bus) => {
          return (
            bus.busNumber &&
            Number.isFinite(Number(bus.latitude)) &&
            Number.isFinite(Number(bus.longitude)) &&
            Math.abs(Number(bus.latitude)) <= 90 &&
            Math.abs(Number(bus.longitude)) <= 180
          );
        })
        .map((bus) => ({
          ...bus,
          latitude: Number(bus.latitude),
          longitude: Number(bus.longitude),
        }));

      setBuses(validBuses);
      setLastFetched(data.fetchedAt ?? new Date().toISOString());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load live buses."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
      requestInProgress.current = false;
    }
  }, [buses.length]);

  useEffect(() => {
    fetchBuses();

    const interval = window.setInterval(() => {
      fetchBuses();
    }, REFRESH_INTERVAL);

    return () => window.clearInterval(interval);
  }, [fetchBuses]);

  const requestLocation = () => {
    if (!navigator.geolocation) {
      setLocationMessage(
        "Your browser does not support location access."
      );
      return;
    }

    setLocationLoading(true);
    setLocationMessage("");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const newLocation = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };

        setUserLocation(newLocation);
        setMode("nearby");
        setLocationLoading(false);
        setLocationMessage("Your location is available.");
      },
      (locationError) => {
        let message = "Unable to get your location.";

        if (locationError.code === 1) {
          message =
            "Location permission was denied. Allow location access in your browser settings.";
        } else if (locationError.code === 2) {
          message = "Your current location is unavailable.";
        } else if (locationError.code === 3) {
          message = "Location request timed out. Please try again.";
        }

        setLocationMessage(message);
        setLocationLoading(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 30000,
      }
    );
  };

  const categories = useMemo(() => {
    const values = buses
      .map((bus) => bus.category || bus.serviceType || "Other")
      .filter(Boolean);

    return Array.from(new Set(values)).sort();
  }, [buses]);

  const nearbyCount = useMemo(() => {
    if (!userLocation) return 0;

    return buses.filter((bus) => {
      return (
        distanceKm(
          userLocation.latitude,
          userLocation.longitude,
          bus.latitude,
          bus.longitude
        ) <= Number(radius)
      );
    }).length;
  }, [buses, userLocation, radius]);

  const visibleBuses = useMemo(() => {
    return buses.filter((bus) => {
      const matchesSearch = bus.busNumber
        .toUpperCase()
        .includes(search.trim().toUpperCase());

      const busCategory = bus.category || bus.serviceType || "Other";
      const matchesCategory =
        category === "All categories" || busCategory === category;

      const matchesDistance =
        mode === "all" ||
        (userLocation !== null &&
          distanceKm(
            userLocation.latitude,
            userLocation.longitude,
            bus.latitude,
            bus.longitude
          ) <= Number(radius));

      return matchesSearch && matchesCategory && matchesDistance;
    });
  }, [buses, search, category, mode, userLocation, radius]);

  const center: [number, number] = userLocation
    ? [userLocation.latitude, userLocation.longitude]
    : [17.9, 79.0];

  const zoom = userLocation ? 13 : 7;

  const formattedLastFetched = lastFetched
    ? new Date(lastFetched).toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "Not available";

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900 md:px-8">
      <div className="mx-auto max-w-7xl space-y-5">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-green-700">
            Telangana Bus Tracker
          </p>

          <h1 className="mt-1 text-3xl font-bold">
            Live Bus Map
          </h1>

          <p className="mt-2 text-slate-600">
            Explore all available TGSRTC GPS buses across Telangana
            or find buses near your current location.
          </p>
        </div>

        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">
              Available buses with GPS
            </p>
            <p className="mt-1 text-2xl font-bold">
              {loading ? "..." : buses.length.toLocaleString("en-IN")}
            </p>
          </div>

          <div className="rounded-xl border bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">
              Buses within {radius} km
            </p>
            <p className="mt-1 text-2xl font-bold">
              {userLocation
                ? nearbyCount.toLocaleString("en-IN")
                : "—"}
            </p>
          </div>

          <div className="rounded-xl border bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">
              Currently displayed
            </p>
            <p className="mt-1 text-2xl font-bold">
              {visibleBuses.length.toLocaleString("en-IN")}
            </p>
          </div>
        </section>

        <section className="rounded-xl border bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="font-semibold">Choose map view</h2>
              <p className="text-sm text-slate-500">
                Switch between the Telangana network and nearby buses.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setMode("all")}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                  mode === "all"
                    ? "bg-green-700 text-white"
                    : "border bg-white text-slate-700"
                }`}
              >
                All Telangana
              </button>

              <button
                type="button"
                onClick={() => setMode("nearby")}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                  mode === "nearby"
                    ? "bg-green-700 text-white"
                    : "border bg-white text-slate-700"
                }`}
              >
                Nearby buses
              </button>

              <button
                type="button"
                onClick={requestLocation}
                disabled={locationLoading}
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              >
                {locationLoading ? "Finding location..." : "Use my location"}
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label
                htmlFor="bus-search"
                className="mb-1 block text-sm font-medium"
              >
                Search bus number
              </label>
              <input
                id="bus-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Example: TS22T6762"
                className="w-full rounded-lg border px-3 py-2 outline-none focus:border-green-600"
              />
            </div>

            <div>
              <label
                htmlFor="bus-category"
                className="mb-1 block text-sm font-medium"
              >
                Bus category
              </label>
              <select
                id="bus-category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                className="w-full rounded-lg border bg-white px-3 py-2"
              >
                <option>All categories</option>
                {categories.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="bus-radius"
                className="mb-1 block text-sm font-medium"
              >
                Nearby search radius
              </label>
              <select
                id="bus-radius"
                value={radius}
                onChange={(event) => setRadius(event.target.value)}
                className="w-full rounded-lg border bg-white px-3 py-2"
              >
                {[1, 5, 10, 25, 50].map((value) => (
                  <option key={value} value={value}>
                    {value} km
                  </option>
                ))}
              </select>
            </div>
          </div>

          {locationMessage && (
            <p className="mt-3 text-sm text-slate-600">
              {locationMessage}
            </p>
          )}

          {mode === "nearby" && !userLocation && (
            <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              Select "Use my location" to find buses within {radius} km.
              Your browser will ask for location permission.
            </p>
          )}

          {error && (
            <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {error}
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs text-slate-500">
                Last feed refresh: {formattedLastFetched}
              </p>
              <p className="mt-1 text-xs text-green-700">
                Auto-refresh every 10 seconds
                {refreshing ? " • Updating GPS..." : " • Ready"}
              </p>
            </div>

            <button
              type="button"
              onClick={fetchBuses}
              disabled={refreshing || loading}
              className="rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {refreshing ? "Refreshing..." : "Refresh buses"}
            </button>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
            <div>
              <h2 className="font-bold">TGSRTC Live Bus Locations</h2>
              <p className="text-sm text-slate-500">
                {visibleBuses.length.toLocaleString("en-IN")} buses displayed
              </p>
            </div>

            <div className="flex flex-wrap gap-3 text-xs text-slate-600">
              <span>
                <span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-green-600" />
                Recent GPS
              </span>
              <span>
                <span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-gray-500" />
                Stale / unknown GPS
              </span>
              <span>
                <span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-blue-600" />
                Your location
              </span>
            </div>
          </div>

          <div className="p-2">
            <BusMapCanvas
              buses={visibleBuses}
              userLocation={userLocation}
              center={center}
              zoom={zoom}
            />
          </div>

          <div className="border-t p-3 text-xs text-slate-500">
            Bus locations are based on the available live vehicle feed.
            GPS positions may be delayed or stale. A map marker does not
            confirm that a bus is currently operating a passenger trip.
          </div>
        </section>

        <div className="flex flex-wrap gap-4 text-sm">
          <a href="/" className="font-semibold text-green-700 hover:underline">
            Home
          </a>
          <a
            href="/live-buses"
            className="font-semibold text-green-700 hover:underline"
          >
            Live buses
          </a>
          <a
            href="/routes"
            className="font-semibold text-green-700 hover:underline"
          >
            Routes
          </a>
        </div>
      </div>
    </main>
  );
}
