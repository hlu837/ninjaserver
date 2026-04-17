// Next.js (App Router) API route
// Using CommonJS module from the rest of the codebase.
import controller from '../../../Main_Controller';
const { handleGradeAVerification } = controller;

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('userId');
    const did = searchParams.get('did');

    if (!userId || !did) {
      return Response.json(
        {
          error: 'Missing required query params: userId, did.',
        },
        { status: 400 }
      );
    }

    // Generate nonce for challenge-response
    const nonce = crypto.randomUUID();

    // Get integrityHash
    const integrityHash = await controller.getIntegrityHash(userId, did);
    return Response.json({ integrityHash, nonce }, { status: 200 });
  } catch (err) {
    return Response.json(
      {
        error: err?.message || 'Failed to get integrity hash.',
      },
      { status: 401 }
    );
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const { userId, did, signature, nonce } = body;

    if (!userId || !did || !signature || !nonce) {
      return Response.json(
        {
          error: 'Missing required fields: userId, did, signature, nonce.',
        },
        { status: 400 }
      );
    }

    // SECURITY: Signature is sent, private key stays in browser
    const result = await controller.handleGradeAVerification(userId, did, signature, nonce);

    return Response.json(
      {
        status: result.status,
        sessionToken: result.sessionToken,
      },
      { status: 200 }
    );
  } catch (err) {
    return Response.json(
      {
        status: err?.status || 'L1 Instance Only',
        error: err?.message || 'Verification failed.',
      },
      { status: 401 }
    );
  }
}

