<div align="center">

# 🚌 Telangana Bus Tracker
### EXPLORE ROUTES • FIND STOPS • PLAN JOURNEYS

**A Telangana-focused public transport exploration and journey-planning web application.**

[![Next.js](https://img.shields.io/badge/Next.js-000000?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org/) [![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/) [![Tailwind](https://img.shields.io/badge/Tailwind-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)

</div>

---

## 🎬 The idea
Finding a suitable bus, nearby stop and possible journey can be difficult when information is spread across sources. This project explores a unified digital experience for public transport information across Telangana.

## ✨ Key capabilities
- 🗺️ Interactive map for available vehicle information.
- 🔎 Bus-number search.
- 🚏 Location-based nearby stop discovery.
- 🧭 Journey planning between supported places and stops.
- 📍 Nearby bus exploration.
- 🚌 Supported service categories.
- 📡 Live-feed freshness and availability information.

## 🧭 Passenger workflow
```mermaid
flowchart TD
 A[Passenger] --> B[Telangana Bus Tracker]
 B --> C{Choose a task}
 C --> D[Search bus]
 C --> E[Find nearby stop]
 C --> F[Plan journey]
 D --> G[Available bus information]
 E --> H[Nearby stops]
 F --> I[Supported route options]
 G --> J[Map and details]
 H --> J
 I --> J
```

## 🏗️ System overview
```mermaid
flowchart LR
 U[Passenger] --> W[Next.js Web App]
 W --> API[Application API]
 API --> GTFS[GTFS Transit Data]
 API --> LIVE[Connected Live Feeds]
 W --> MAP[Leaflet Map]
 API --> PLAN[Journey Planning]
```

| Area | Technologies |
|---|---|
| Application | Next.js, React, TypeScript |
| Styling | Tailwind CSS |
| Mapping | Leaflet, React Leaflet |
| Transit data | GTFS datasets |
| Live information | Connected TGSRTC-related feeds |

## 🗂️ Structure
```text
telangana-bus-tracker/
├── app/       # Pages and API routes
├── data/gtfs/ # Transit data
├── lib/       # Application utilities
├── public/
└── README.md
```

## 🚀 Run locally
Requirements: Node.js and npm.

```bash
git clone https://github.com/thupakula-karthik/telangana-bus-tracker.git
cd telangana-bus-tracker
npm install
npm run dev
```
Open `http://localhost:3000`. Check a production build with `npm run build`.

## 📡 Data limitations
Coverage, route availability and live vehicle freshness depend on connected datasets and upstream providers. A journey option may not be available for every origin/destination pair.

## 👨‍💻 Developer
**Thupakula Karthik** · [GitHub](https://github.com/thupakula-karthik) · [LinkedIn](https://www.linkedin.com/in/karthikkucet/)

<div align="center">**Making public transport information easier to explore.** 🚌</div>