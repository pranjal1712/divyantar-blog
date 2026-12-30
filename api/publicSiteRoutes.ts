import express from 'express';
import {getBlogPage, getBlogSitemapPages} from './blog/pages.ts';
import {getLaunchFlag} from './config/launchDefaults.ts';
import {getPublicBaseUrl} from './config/publicUrl.ts';
import {
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  getXRobotsTagHeaderForPath,
} from '../config/publicSeo.ts';

/**
 * Sets the HTTP X-Robots-Tag header on HTML page routes that should not be indexed
 * (for example, `noindex, follow` on /rashi, /rashi/*, /hi, and /hi/* while
 * INDEX_RASHI_AND_HINDI=false, and `noindex, nofollow` on unpublished guides,
 * app routes, console/admin, and 404s).
 */
export function createPublicRobotsHeaderMiddleware(): express.RequestHandler {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return next();
    }
    const reqPath = req.path || '/';
    if (
      reqPath.startsWith('/api') ||
      reqPath.startsWith('/assets/') ||
      reqPath.startsWith('/@') ||
      reqPath.startsWith('/src/') ||
      reqPath.startsWith('/node_modules/')
    ) {
      return next();
    }
    const lastSeg = reqPath.split('/').pop() || '';
    if (/\.[a-z0-9]{1,8}$/i.test(lastSeg)) {
      return next();
    }
    const blogPage = getBlogPage(reqPath);
    const xRobots = blogPage
      ? blogPage.seo.robots === 'index, follow'
        ? null
        : blogPage.seo.robots
      : getXRobotsTagHeaderForPath(reqPath);
    if (xRobots) {
      res.setHeader('X-Robots-Tag', xRobots);
    }
    next();
  };
}

/**
 * Serves crawler-friendly /robots.txt, /sitemap.xml, /llms.txt,
 * and the IndexNow static verification file /<INDEXNOW_KEY>.txt.
 */
export function createPublicSiteCrawlerRouter(): express.Router {
  const router = express.Router();

  router.get('/robots.txt', (req, res) => {
    const baseUrl = getPublicBaseUrl(req);
    res.type('text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buildRobotsTxt(baseUrl));
  });

  router.get('/sitemap.xml', (req, res) => {
    const baseUrl = getPublicBaseUrl(req);
    res.type('application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buildSitemapXml(baseUrl, getBlogSitemapPages()));
  });

  router.get('/llms.txt', (req, res) => {
    const baseUrl = getPublicBaseUrl(req);
    res.type('text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buildLlmsTxt(baseUrl));
  });

  const indexNowKey = getLaunchFlag('INDEXNOW_KEY').trim();
  if (indexNowKey) {
    router.get(`/${indexNowKey}.txt`, (_req, res) => {
      res.type('text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(indexNowKey);
    });
  }

  return router;
}
