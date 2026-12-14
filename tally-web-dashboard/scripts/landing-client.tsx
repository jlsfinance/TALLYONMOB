import { hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import SyncoraLandingPage from '../src/pages/SyncoraLandingPage';

hydrateRoot(document.getElementById('root')!,
    <BrowserRouter future={{v7_startTransition:true, v7_relativeSplatPath:true}}>
        <SyncoraLandingPage standalone />
    </BrowserRouter>
);
