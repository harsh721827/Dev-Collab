/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import AppRoutes from './routes/AppRoutes';
import { UserProvider } from './context/user.context';

export default function App() {
    return (
        <UserProvider>
            <AppRoutes />
        </UserProvider>
    );
}
