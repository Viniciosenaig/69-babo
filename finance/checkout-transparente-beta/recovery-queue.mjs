
/** Use only an internal connection to the dedicated Pix test database. */
export function makeRecoveryQueue(db){
 if(typeof db?.query!=='function')throw TypeError('A private database client is required');
 return {
  async claim(){return (await db.query('select transparent_beta_ledger.recovery_claim() as job')).rows[0].job;},
  async finish({jobId,leaseToken,kind,reason}){
   return (await db.query('select transparent_beta_ledger.recovery_finish($1,$2,$3,$4) as applied',[jobId,leaseToken,kind,reason])).rows[0].applied===true;
  }
 };
}
