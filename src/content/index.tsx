import React from 'react';
import { createRoot } from 'react-dom/client';
import { IslandApp } from './IslandApp';
import islandCss from './island.css?inline';

const HOST_ID = 'interview-island-host';

function mountIsland() {
  if (document.getElementById(HOST_ID)) return;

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

  (document.body || document.documentElement).appendChild(host);

  createRoot(mountNode).render(
    <React.StrictMode>
      <IslandApp />
    </React.StrictMode>,
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountIsland, { once: true });
} else {
  mountIsland();
}
