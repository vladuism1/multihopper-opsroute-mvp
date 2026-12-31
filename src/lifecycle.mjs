/**
 * Executes MultiHopper's mandatory two-call confirm-broadcast lifecycle:
 * 1. estimateTransfer (optional pre-flight check)
 * 2. createTransfer
 * 3. prepareTransfer (handles resume.nothingToDo / resume.routeAlreadyDeployed)
 * 4. Sign & broadcast keeperFundingTx FIRST -> confirmBroadcast immediately (locks anti-double-funding)
 * 5. Sign & broadcast routeInitTxs, orchestratorInitTx, sessionInitTxs, dispersionInitTxs in order
 * 6. confirmBroadcast second time -> verify transfer.status moved past "awaiting_signature"
 *
 * `signer` contract:
 *   {
 *     signAndBroadcast(base64Tx: string, meta: { group: string, index: number, versioned: boolean }): Promise<string>
 *   }
 */
export function extractTransferStatus(response) {
  return response?.transfer?.status ?? response?.status ?? null;
}

export async function executeTransferLifecycle({
  client,
  payload,
  signer,
  runEstimate = true,
  pollAttempts = 5,
  pollIntervalMs = 1500,
  onEvent = () => {},
}) {
  if (!signer || typeof signer.signAndBroadcast !== 'function') {
    throw new Error('signer.signAndBroadcast(base64Tx, meta) is required');
  }

  let estimate = null;
  if (runEstimate) {
    estimate = await client.estimateTransfer(payload);
    onEvent({ step: 'estimated', estimate });
  }

  const created = await client.createTransfer(payload);
  const transferId = created?.id ?? created?.transfer?.id;
  if (!transferId) {
    throw new Error('createTransfer response did not include a transfer id');
  }
  onEvent({ step: 'created', transferId, created });

  const prepared = await client.prepareTransfer(transferId);
  onEvent({ step: 'prepared', transferId, resume: prepared?.resume ?? null });

  if (prepared?.resume?.nothingToDo) {
    const status = await client.getTransfer(transferId);
    onEvent({ step: 'nothing_to_do', transferId, status: extractTransferStatus(status) });
    return { transferId, estimate, created, prepared, confirmResponses: [], finalState: status };
  }

  const txs = prepared?.preparedTxs || {};
  const confirmResponses = [];
  const remainingSignatures = {};

  // Step 4: MANDATORY standalone keeperFundingTx broadcast + immediate confirm-broadcast
  if (txs.keeperFundingTx) {
    const keeperSig = await signer.signAndBroadcast(txs.keeperFundingTx, {
      group: 'keeperFundingTx',
      index: 0,
      versioned: true,
    });
    const firstConfirm = await client.confirmBroadcast(transferId, {
      keeperFundingSignature: keeperSig,
    });
    confirmResponses.push({ stage: 'keeper_funding', response: firstConfirm });
    onEvent({
      step: 'keeper_confirmed',
      transferId,
      signature: keeperSig,
      status: extractTransferStatus(firstConfirm),
    });
  }

  // Step 5: Remaining groups in exact deployment order
  if (!prepared?.resume?.routeAlreadyDeployed && Array.isArray(txs.routeInitTxs) && txs.routeInitTxs.length > 0) {
    const sigs = [];
    for (let i = 0; i < txs.routeInitTxs.length; i++) {
      sigs.push(
        await signer.signAndBroadcast(txs.routeInitTxs[i], {
          group: 'routeInitTxs',
          index: i,
          versioned: true,
        })
      );
    }
    remainingSignatures.routeInitSignatures = sigs;
  }

  if (txs.orchestratorInitTx) {
    remainingSignatures.orchestratorInitSignature = await signer.signAndBroadcast(
      txs.orchestratorInitTx,
      { group: 'orchestratorInitTx', index: 0, versioned: false }
    );
  }

  if (Array.isArray(txs.sessionInitTxs) && txs.sessionInitTxs.length > 0) {
    const sigs = [];
    for (let i = 0; i < txs.sessionInitTxs.length; i++) {
      sigs.push(
        await signer.signAndBroadcast(txs.sessionInitTxs[i], {
          group: 'sessionInitTxs',
          index: i,
          versioned: true,
        })
      );
    }
    remainingSignatures.sessionInitSignatures = sigs;
  }

  if (Array.isArray(txs.dispersionInitTxs) && txs.dispersionInitTxs.length > 0) {
    const sigs = [];
    for (let i = 0; i < txs.dispersionInitTxs.length; i++) {
      sigs.push(
        await signer.signAndBroadcast(txs.dispersionInitTxs[i], {
          group: 'dispersionInitTxs',
          index: i,
          versioned: true,
        })
      );
    }
    remainingSignatures.dispersionInitSignatures = sigs;
  }

  // Step 6: Second confirm-broadcast call + explicit JSON body status check
  let finalState = null;
  if (Object.keys(remainingSignatures).length > 0) {
    const secondConfirm = await client.confirmBroadcast(transferId, remainingSignatures);
    confirmResponses.push({ stage: 'deployment_bundle', response: secondConfirm });
    finalState = secondConfirm;

    let currentStatus = extractTransferStatus(secondConfirm);
    onEvent({ step: 'bundle_confirmed', transferId, status: currentStatus });

    // MultiHopper field note: confirm-broadcast can return HTTP 200 while still "awaiting_signature"
    // if RPC indexing lags. Always inspect body status rather than relying on HTTP 200 alone.
    for (let attempt = 0; attempt < pollAttempts && currentStatus === 'awaiting_signature'; attempt++) {
      if (pollIntervalMs > 0) {
        await new Promise((r) => setTimeout(r, pollIntervalMs));
      }
      finalState = await client.getTransfer(transferId);
      currentStatus = extractTransferStatus(finalState);
      onEvent({ step: 'polled', transferId, attempt: attempt + 1, status: currentStatus });
    }
  } else {
    finalState = await client.getTransfer(transferId);
  }

  return {
    transferId,
    estimate,
    created,
    prepared,
    confirmResponses,
    finalState,
    status: extractTransferStatus(finalState),
  };
}
