/**
 * `buildApp(deps)`: monta o Fastify sem abrir porta (os testes usam `inject`).
 */
import multipart from '@fastify/multipart';
import type { DeviceAuthenticator, EngineClient, Logger, QueuePublisher } from '@genus/shared';
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import { healthRoutes } from './modules/health/routes';
import { punchRoutes } from './modules/punches/routes';
import type { PunchService } from './modules/punches/service';
import type { PunchStatusService } from './modules/punches/status-service';
import { registerApiDocs } from './plugins/api-docs';
import { registerDeviceKeyAuth } from './plugins/device-key-auth';
import { registerErrorHandling } from './plugins/error-handler';
import { registerServiceKeyAuth } from './plugins/service-key-auth';

export interface AppDeps {
  logger: Logger;
  pool: Pick<Pool, 'query'>;
  engine: EngineClient;
  /** Só para `/health/ready` (campo `queue`). */
  queuePublisher: QueuePublisher;
  punchService: PunchService;
  punchStatusService: PunchStatusService;
  /**
   * Autentica pela chave do aparelho (`X-Device-Key`, conferida no banco `app`) o `/coletor/totem/*`
   * e, fora do modo de dev, o `/coletor/*`. Ausente = só existe o modo de dev (sem banco `app`).
   */
  deviceAuthenticator?: DeviceAuthenticator;
  /**
   * SÓ DEV: `/coletor/*` por chave de serviço compartilhada (`X-Service-Key`), com o aparelho fixo de
   * `deviceAuthenticator`. O container só preenche com APP_ENV=dev, e o env recusa as variáveis fora
   * de dev. Ausente = `/coletor/*` exige a chave do aparelho.
   */
  devServiceKeyAuth?: { serviceKeys: string[]; deviceAuthenticator: DeviceAuthenticator };
  maxImageBytes: number;
  exposeTimings: boolean;
  /** Swagger em /docs. Só true com APP_ENV=dev; mesmo assim só atende 127.0.0.1/::1. */
  apiDocs?: boolean;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    loggerInstance: deps.logger as FastifyBaseLogger,
    logController: new LogController({ disableRequestLogging: true }),
    // Um pouco acima do limite da imagem: o multipart é quem recusa com 413.
    bodyLimit: deps.maxImageBytes + 64 * 1024,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandling(app);

  await app.register(multipart, {
    limits: {
      fileSize: deps.maxImageBytes,
      files: 1,
      fields: 16,
      fieldSize: 256,
      fieldNameSize: 64,
      parts: 20,
    },
  });

  // Antes das rotas: o @fastify/swagger coleta as rotas registradas depois dele.
  if (deps.apiDocs) await registerApiDocs(app);

  await app.register(healthRoutes, { pool: deps.pool, engine: deps.engine, queue: deps.queuePublisher });

  // `/coletor/*`: a chave do aparelho diz a conta, o estabelecimento e o aparelho. O modo da chave de
  // serviço (aparelho fixo da configuração) só existe em dev.
  const devServiceKeyAuth = deps.devServiceKeyAuth;
  const deviceAuthenticator = deps.deviceAuthenticator;
  if (devServiceKeyAuth) {
    await app.register(
      async (scope) => {
        registerServiceKeyAuth(scope, {
          serviceKeys: devServiceKeyAuth.serviceKeys,
          deviceAuthenticator: devServiceKeyAuth.deviceAuthenticator,
          logger: deps.logger,
        });
        await scope.register(punchRoutes, {
          service: deps.punchService,
          statusService: deps.punchStatusService,
          exposeTimings: deps.exposeTimings,
          mode: 'service',
        });
      },
      { prefix: '/coletor' },
    );
  } else if (deviceAuthenticator) {
    await app.register(
      async (scope) => {
        // Escopo encapsulado: o hook vale só para as rotas registradas aqui, não para /coletor/totem.
        registerDeviceKeyAuth(scope, { deviceAuthenticator, logger: deps.logger });
        await scope.register(punchRoutes, {
          service: deps.punchService,
          statusService: deps.punchStatusService,
          exposeTimings: deps.exposeTimings,
          mode: 'device',
        });
      },
      { prefix: '/coletor' },
    );
  } else {
    throw new Error('collector-api: sem autenticação para /coletor (falta o banco app ou o modo de dev)');
  }

  // Totem web: a credencial é a chave do aparelho (o navegador não guarda segredo de serviço).
  if (deviceAuthenticator) {
    await app.register(
      async (scope) => {
        registerDeviceKeyAuth(scope, { deviceAuthenticator, logger: deps.logger });
        await scope.register(punchRoutes, {
          service: deps.punchService,
          statusService: deps.punchStatusService,
          exposeTimings: deps.exposeTimings,
          mode: 'totem',
        });
      },
      { prefix: '/coletor/totem' },
    );
  }

  return app;
}
