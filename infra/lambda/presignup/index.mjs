import { CognitoIdentityProviderClient, AdminAddUserToGroupCommand } from '@aws-sdk/client-cognito-identity-provider';

// PreSignUp trigger: auto-confirm federated (Google) users whose email is on the
// allowlist (or when no allowlist is configured) and add them to the 'admin' group.
const client = new CognitoIdentityProviderClient({});
export const handler = async (event) => {
  const email = (event.request.userAttributes.email ?? '').toLowerCase();
  const allow = (process.env.ADMIN_ALLOWED_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  const isFederated = Boolean(event.triggerSource?.includes('Google') || event.callerContext?.clientId);
  if (allow.length > 0 && !allow.includes(email)) {
    throw new Error('UnauthorizedEmail: this account is not authorized for Studio Admin.');
  }
  if (isFederated) {
    event.response.autoConfirmUser = true;
    const poolId = event.userPoolId;
    const userName = event.userName;
    // Group membership via AdminAddUserToGroup requires the username as created;
    // for federated users Cognito expects the full federated username.
    try {
      const federatedName = userName.includes('_') ? userName : userName;
      await client.send(new AdminAddUserToGroupCommand({ UserPoolId: poolId, Username: federatedName, GroupName: 'admin' }));
    } catch (err) {
      console.error('presignup.add_to_group_failed', err);
    }
  }
  return event;
};
