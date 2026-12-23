import fp from 'fastify-plugin';
import jwt from '@fastify/jwt';
import cookie from '@fastify/cookie';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { config } from '../config.js';

/**
 * Registers JWT + cookie plugins and adds the `authenticate` decorator.
 *
 * Usage on a route:
 *   { preHandler: [app.authenticate] }
 *
 * After authenticate runs, request.user is typed as AuthUser & { sessionId }.
 */
export default fp(async (app: FastifyInstance) => {
  await app.register(cookie, {
    secret: config.jwt.secret,
    hook: 'onRequest',
  });

  await app.register(jwt, {
    secret: config.jwt.secret,
    sign: { expiresIn: config.jwt.accessExpiresIn },
  });

  app.decorate(
    'authenticate',
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        await request.jwtVerify();
        // Remap JWT payload -> request.user
        const p = request.user as any;
        // Defense-in-depth: external portal tokens can NEVER authenticate into internal ERP routes
        if (p.scope === 'portal') {
          return reply.code(403).send({ error: 'Portal tokens cannot access internal ERP endpoints' });
        }
        request.user = {
          id: p.sub,
          sessionId: p.sessionId,
          email: p.email,
          fullName: p.fullName,
          isSystemAdmin: p.isSystemAdmin,
          // Trusted active tenant context (bound via select-context). Carried
          // through so resolveTenantContext can read it without re-decoding.
          activeCompanyId: p.activeCompanyId ?? null,
          activePlantId: p.activePlantId ?? null,
          scope: 'erp',
        };
      } catch (e: any) {
        request.log.error(e, 'JWT Verify failed');
        reply.code(401).send({ error: 'Unauthorized', details: e.message });
      }
    }
  );

  // GAP 11: Strict isolated authenticator for external Vendor/Customer Portal JWTs
  app.decorate(
    'authenticatePortal',
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        await request.jwtVerify();
        const p = request.user as any;
        if (
          p.scope !== 'portal' ||
          !p.sub ||
          !p.companyId ||
          !p.partyId ||
          (p.partyType !== 'supplier' && p.partyType !== 'customer')
        ) {
          return reply.code(403).send({ error: 'Valid portal session required' });
        }
        request.portalUser = {
          id: p.sub,
          sessionId: p.sessionId,
          companyId: p.companyId,
          partyType: p.partyType,
          partyId: p.partyId,
          email: p.email,
          fullName: p.fullName,
        };
      } catch (e: any) {
        request.log.error(e, 'Portal JWT Verify failed');
        reply.code(401).send({ error: 'Unauthorized', details: e.message });
      }
    }
  );
});
