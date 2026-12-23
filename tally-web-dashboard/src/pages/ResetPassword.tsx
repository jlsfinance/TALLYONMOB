import { useEffect } from 'react';
import { initialRecovery } from '../lib/recovery';
import SyncoraBrand from '../components/common/SyncoraBrand';
import RecoveryForm from '../components/login/RecoveryForm';
import './SyncoraAccess.css';

export default function ResetPassword() {
    useEffect(() => { document.title = 'Reset password | Syncora'; }, []);
    return <main className="access recovery-page">
        <section className="access-wrap">
            <SyncoraBrand theme="auto" subtitle="TALLY ON MOBILE" iconSize={36} wordmarkHeight={16}/>
            <h1>Reset password</h1>
            <RecoveryForm callback={initialRecovery}/>
        </section>
    </main>;
}
