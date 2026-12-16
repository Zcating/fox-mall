import type {
  ExecArgs,
  IAuthModuleService,
  IUserModuleService,
  MedusaContainer,
} from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { createUserAccountWorkflow } from "@medusajs/medusa/core-flows";

export const DEMO_ADMIN = {
  email: "admin@fox.dev",
  password: "Abcd1234",
  first_name: "Demo",
  last_name: "Admin",
};

export async function ensureDemoAdmin(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const userModuleService: IUserModuleService = container.resolve(Modules.USER);
  const authModuleService: IAuthModuleService = container.resolve(Modules.AUTH);

  const [existingUser] = await userModuleService.listUsers({
    email: DEMO_ADMIN.email,
  });

  if (existingUser) {
    logger.info(`Demo admin ${DEMO_ADMIN.email} already exists, skipping.`);
    return existingUser;
  }

  let authIdentityId: string;
  const [existingProviderIdentity] =
    await authModuleService.listProviderIdentities({
      entity_id: DEMO_ADMIN.email,
      provider: "emailpass",
    });

  if (existingProviderIdentity?.auth_identity_id) {
    authIdentityId = existingProviderIdentity.auth_identity_id;
  } else {
    const registerResponse = await authModuleService.register("emailpass", {
      body: {
        email: DEMO_ADMIN.email,
        password: DEMO_ADMIN.password,
      },
    });

    if (!registerResponse.success || !registerResponse.authIdentity) {
      throw new Error(
        `Failed to register demo admin ${DEMO_ADMIN.email}: ${
          registerResponse.error ?? "unknown error"
        }`
      );
    }

    authIdentityId = registerResponse.authIdentity.id;
  }

  const { result: user } = await createUserAccountWorkflow(container).run({
    input: {
      authIdentityId,
      userData: {
        email: DEMO_ADMIN.email,
        first_name: DEMO_ADMIN.first_name,
        last_name: DEMO_ADMIN.last_name,
      },
    },
  });

  logger.info(`Created demo admin ${DEMO_ADMIN.email}.`);
  return user;
}

export default async function seedAdmin({ container }: ExecArgs) {
  await ensureDemoAdmin(container);
}
