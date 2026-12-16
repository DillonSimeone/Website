import {procession} from './procession.mjs';
import { loadCity } from './data.mjs';

self.onmessage = async ({ data }) => {
    try {
        const city = await loadCity(data);
        city.procession=procession(city);
        const {routes,lookup}=city.procession;
        self.postMessage({ city }, [routes.buffer,lookup.buffer,city.edges.buffer, city.lots.buffer, city.approaches.buffer, city.streets.buffer]);
    } catch (error) {
        self.postMessage({ error: error.message });
    }
};
