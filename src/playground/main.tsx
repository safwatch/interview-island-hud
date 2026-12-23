import React from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/app.css';
import { PlaygroundApp } from './PlaygroundApp';
import { IslandApp } from '../content/IslandApp';
import islandCss from '../content/island.css?inline';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PlaygroundApp />
  </React.StrictMode>,
);

// Mount the Shadow DOM teleprompter directly on the playground page if not already mounted by content.js
const HOST_ID = 'interview-island-host';
if (!document.getElementById(HOST_ID)) {
  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.position = 'fixed';
  host.style.top = '0';
  host.style.left = '0';
  host.style.width = '0';
  host.style.height = '0';
  host.style.zIndex = '2147483647';
  const shadow = host.attachShadow({ mode: 'open' });
  const styleEl = document.createElement('style');
  styleEl.textContent = islandCss;
  shadow.appendChild(styleEl);
  const mountNode = document.createElement('div');
  shadow.appendChild(mountNode);
  document.body.appendChild(host);
  createRoot(mountNode).render(
    <React.StrictMode>
      <IslandApp forceVisible />
    </React.StrictMode>,
  );
}
