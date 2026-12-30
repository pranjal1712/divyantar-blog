import {Router} from 'express';
import {z} from 'zod';
import {isPillarKey} from '../compass/pillars.ts';
import {verifyBearerToken} from '../firebaseAdmin.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {
  addFamilyMember,
  getCoupleCompatibilityView,
  getFamilyOverview,
  removeFamilyMember,
  updateFamilyMember,
} from './service.ts';

const birthPlaceSchema = z.object({
  city: z.string().trim().min(1).max(80),
  state: z.string().trim().max(80).default(''),
  country: z.string().trim().max(80).default('India'),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  timezone: z.string().trim().max(60).optional(),
  source: z.enum(['cities', 'google_places', 'nominatim']).default('cities'),
});

const relationSchema = z.enum(['partner', 'mother', 'father', 'child', 'sibling', 'other']);
const timeConfSchema = z.enum(['exact', 'approximate', 'unknown']);

const addMemberSchema = z.object({
  relation: relationSchema,
  name: z.string().trim().min(1).max(60),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  birthTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  timeConfidence: timeConfSchema.default('unknown'),
  birthPlace: birthPlaceSchema,
  consent: z.boolean(),
});

const updateMemberSchema = z.object({
  relation: relationSchema.optional(),
  name: z.string().trim().min(1).max(60).optional(),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  birthTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  timeConfidence: timeConfSchema.optional(),
  birthPlace: birthPlaceSchema.optional(),
});

export function createFamilyRouter(): Router {
  const router = Router();

  router.get('/family/overview', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const area = isPillarKey(req.query.area) ? req.query.area : 'kama';
      const language = normalizeLanguage(req.query.language);
      const overview = await getFamilyOverview({
        uid: decoded.uid,
        area,
        language,
      });
      res.json(overview);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load Parivaar overview.',
      });
    }
  });

  router.post('/family/members', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const parsed = addMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please check the member details.',
      });
      return;
    }
    try {
      const result = await addFamilyMember({
        uid: decoded.uid,
        relation: parsed.data.relation,
        name: parsed.data.name,
        birthDate: parsed.data.birthDate,
        birthTime: parsed.data.birthTime ?? null,
        timeConfidence: parsed.data.timeConfidence,
        birthPlace: parsed.data.birthPlace,
        consent: parsed.data.consent,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to add family member.',
      });
    }
  });

  router.patch('/family/members/:memberId', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const parsed = updateMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid update payload.',
      });
      return;
    }
    try {
      const result = await updateFamilyMember({
        uid: decoded.uid,
        memberId: req.params.memberId,
        ...parsed.data,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to update family member.',
      });
    }
  });

  router.delete('/family/members/:memberId', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const result = await removeFamilyMember({
        uid: decoded.uid,
        memberId: req.params.memberId,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to remove family member.',
      });
    }
  });

  router.get('/family/couple/:memberId', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const language = normalizeLanguage(req.query.language);
      const view = await getCoupleCompatibilityView({
        uid: decoded.uid,
        memberId: req.params.memberId,
        language,
      });
      res.json(view);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to load Couple compatibility.',
      });
    }
  });

  return router;
}
