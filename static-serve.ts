import path from 'path';
import express from 'express';
import fs from 'fs';

/**
 * Sets up static file serving for the Express app
 * @param app Express application instance
 */
export function setupStaticServing(app: express.Application) {
  const publicDir = path.join(process.cwd(), 'public');
  
  // Serve static files from the public directory
  app.use(express.static(publicDir));

  // For any other routes, serve the index.html file
  app.get('/*splat', (req, res, next) => {
    // Skip API routes
    if (req.path.startsWith('/api/')) {
      return next();
    }
    // Skip image routes that are handled by a different static handler
    if (req.path.startsWith('/images/')) {
      return next();
    }

    // Check if the requested file exists in the public directory
    const requestedPath = path.join(publicDir, req.path);
    if (fs.existsSync(requestedPath) && fs.statSync(requestedPath).isFile()) {
      // If it's an existing file (like favicon.ico, etc.), let the static handler serve it.
      // This check prevents serving index.html for existing assets.
      return next();
    }
    
    // For all other non-API, non-image GET requests, serve the main app.
    res.sendFile(path.join(publicDir, 'index.html'));
  });
}
