import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../../config';
import { UnauthorizedError } from '../../lib/errors';
import { Router, type RequestHandler } from 'express';
import { input, validate } from '../../middleware/validate';
import { fundingWebhookSchema } from './funding.schemas';
import { processFundingEvent } from './funding.service';

export const webhookRouter = Router();

const verifyFunding: RequestHandler = (req, _res, next) => {
  const secret = config.webhooks.providerSecret;
  const signature = req.header('X-Provider-Signature')?.match(/^sha512=([a-fA-F0-9]{128})$/);
  if (!secret || !req.rawBody || !signature) throw new UnauthorizedError('Missing provider signature');
  const expected = createHmac('sha512', secret).update(req.rawBody).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature[1]!, 'hex'))) {
    throw new UnauthorizedError('Invalid provider signature');
  }
  next();
};

webhookRouter.post('/funding', verifyFunding, validate('body', fundingWebhookSchema), async (req, res) => {
  const outcome = await processFundingEvent(input(req, 'body', fundingWebhookSchema));
  res.status(200).json({ received: true, outcome });
});
