import express from 'express';
import {
  getPublicHealth,
  getDetailedHealth,
} from '../controllers/healthController.js';
import { internalHealthAuth } from '../middleware/internalHealthAuth.js';

const router = express.Router();

// Minimal public health check (no dependency or configuration disclosure)
router.get('/', getPublicHealth);

// Detailed dependency health protected by internal authentication
router.get('/details', internalHealthAuth, getDetailedHealth);

export default router;
