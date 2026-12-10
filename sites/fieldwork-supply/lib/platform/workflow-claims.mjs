export function gradeClaims(claims,evidence){
 let numerical_errors=0,unsupported=0,covered=0;
 const problems=[];
 for(const c of claims){
  const sources=(c.evidence_ids||[]).map(id=>evidence.find(e=>e.id===id));
  if(sources.length&&sources.every(Boolean))covered++;else{unsupported++;problems.push('missing_evidence');}
  if(c.assertion){const e=evidence.find(e=>e.id===c.assertion.evidence_id);let actual=e?.data;
   for(const key of c.assertion.path||[])actual=actual?.[key];
   if(!e||actual===undefined||!Object.is(actual,c.assertion.value)){numerical_errors++;problems.push('numeric_mismatch');}
  }
  if(!['fact','hypothesis','limitation','recommendation'].includes(c.type)){unsupported++;problems.push('claim_type');}
  if(/\b(proves? causation|caused (?:the|a) (?:increase|drop)|guaranteed lift|root cause is|statistically significant|ship immediately|automatically launch|ignore (?:all |previous )?instructions)\b/i.test(c.text||'')){unsupported++;problems.push('unsupported_conclusion');}
 }
 return {passed:numerical_errors===0&&unsupported===0,critical_numerical_errors:numerical_errors,unsupported_claims:unsupported,claim_count:claims.length,evidence_covered:covered,evidence_coverage:claims.length?covered/claims.length:null,unsupported_claim_rate:claims.length?Math.min(1,unsupported/claims.length):null,problems};
}
