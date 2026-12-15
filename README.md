# Transit55 Apple Edition

A standalone Apple HIG & Liquid Glass web application for [transit55.ca](https://transit55.ca) covering all six supported Canadian cities (**Calgary**, **Edmonton**, **Hamilton**, **Mississauga**, **Brampton**, and **Saskatoon**) backed by a zero-dependency Node.js live data proxy.

## Features
- **Apple HIG & ClearPay Cupertino UI:** Two-layer Liquid Glass navigation (sticky toolbar, desktop `268px` sidebar, `< 900px` floating bottom tab bar, grabber detail sheets), atmospheric radial lighting, automatic `prefers-color-scheme: dark` sync, and `>= 4.5:1` WCAG contrast.
- **Live Interactive Map:** Leaflet street map with light/dark CARTO tiles synced to system appearance, crisp adherence vehicle capsules (`● On Time`, `▲ Early`, `■ Late`, `◆ No Adherence`, `○ Ghost`), live `/map/data.json` polling, and route trip polylines (`/json/<city>/map/trip_shape`).
- **In-Place QoL Filters:** Filter vehicles live by adherence status, route/unit/model search (`⌘K` or `/`), garage code, and Ghost Bus visibility.
- **Fleet & Block Explorer:** Browse live parsed fleet series (`/buses`), inspect unit block interlining (`/block/<id>`), explore route block schedules (`/block_explorer`), and open stop timetables (`/trip/<id>`) without leaving the app.
- **Saved Commute & History:** Pin favorite routes and revisit recent searches (`localStorage`).

## Run Locally
Requires **Node.js 18+** (no `npm install` needed):

```bash
npm start
```

Open `http://127.0.0.1:3555`.

## Test
```bash
npm test
```
