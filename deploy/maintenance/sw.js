// Service worker de maintenance : remplace l'ancien, vide ses caches et recharge les onglets,
// pour que les visiteurs voient la page de maintenance au lieu de l'ancienne application en cache.
// Au retour du vrai front, l'application réenregistre son propre service worker.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window' });
    clients.forEach((c) => c.navigate(c.url));
  })());
});
