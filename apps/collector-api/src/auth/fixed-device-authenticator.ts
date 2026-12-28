import type { DeviceAuthenticator, DeviceContext } from '@genus/shared';

/**
 * SÓ DEV: devolve sempre o mesmo contexto, vindo da configuração
 * (DEV_TENANT_ID, DEV_ESTABLISHMENT_ID, DEV_DEVICE_ID), no modo da chave de
 * serviço. Fora de dev o env recusa essas variáveis e o container não monta
 * este autenticador: o aparelho se autentica pela própria chave
 * (`DbDeviceAuthenticator`). O contexto NUNCA vem do corpo da requisição.
 */
export class FixedDeviceAuthenticator implements DeviceAuthenticator {
  constructor(private readonly context: DeviceContext) {}

  async resolve(): Promise<DeviceContext> {
    return { ...this.context };
  }
}
