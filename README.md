# 🚌 Telangana Bus Tracker

A Telangana-focused bus tracking and journey planning web application designed to help passengers explore bus locations, nearby stops and travel options.

## ✨ Features

- **Live Bus Tracking:** View available bus location information from the connected transport data source.
- **Live Bus Map:** Explore bus locations using an interactive map.
- **Nearby Buses:** Find buses around your current location.
- **Bus Search:** Search for buses using their bus number.
- **Journey Planning:** Search for travel options between supported stops.
- **Nearby Bus Stops:** Discover bus stops using location-based search.
- **Live Status:** View GPS freshness and live-feed information.
- **Service Categories:** Explore different bus service categories.

## 🛠️ Technology Stack

- Next.js 16
- React 19
- TypeScript
- Tailwind CSS
- Leaflet
- React Leaflet
- GTFS transit data
- TGSRTC-related live transit feeds

## 🏗️ Project Structure

```text
telangana-bus-tracker/
├── app/
│   ├── api/
│   ├── bus/
│   └── page.tsx
├── data/
│   └── gtfs/
├── lib/
├── public/
├── package.json
└── README.md
```

## ⚙️ Getting Started

### Prerequisites

- Node.js
- npm

### 1. Clone the repository

```bash
git clone https://github.com/thupakula-karthik/telangana-bus-tracker.git
cd telangana-bus-tracker
```

### 2. Install dependencies

```bash
npm install
```

### 3. Start the development server

```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

### 4. Build for production

```bash
npm run build
```

## 🗺️ Data and Mapping

The application uses transit datasets and connected live-feed services to display bus and stop information. The availability and freshness of live bus information depend on the upstream data provider.

## 🎯 Project Goal

To make public transportation information easier to explore and help passengers plan journeys across Telangana.

## 👨‍💻 Developer

**Thupakula Karthik**

- GitHub: https://github.com/thupakula-karthik
- LinkedIn: https://www.linkedin.com/in/karthikkucet/
- Portfolio: https://thupakulakarthik.netlify.app/
- Website Link: https://telangana-bus-tracker.vercel.app/

---

*Built to make public transport information more accessible.*
