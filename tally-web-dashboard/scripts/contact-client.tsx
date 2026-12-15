import {hydrateRoot} from 'react-dom/client';
import {Router,createPath,type To} from 'react-router-dom';
import {Toaster} from 'react-hot-toast';
import ContactUsPage from '../src/pages/ContactUsPage';

const href=(to:To)=>typeof to==='string'?to:createPath(to);
const navigator={
    createHref:href, go:(steps:number)=>history.go(steps),
    push:(to:To)=>location.assign(href(to)), replace:(to:To)=>location.replace(href(to))
};
hydrateRoot(document.getElementById('root')!,
    <Router location={location} navigator={navigator} future={{v7_relativeSplatPath:true}}>
        <ContactUsPage/>
    </Router>
);
import {createRoot} from 'react-dom/client';
const toasts=document.createElement('div');
document.body.append(toasts);
createRoot(toasts).render(<Toaster/>);
