/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

import React, { Suspense, useContext, useEffect, useMemo } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import Loading from './components/common/ui/Loading';
import { AuthRedirect, PrivateRoute, AdminRoute } from './helpers';
import { lazyPage, preloadPages } from './helpers/lazyPage';
import { StatusContext } from './context/Status';

import {
  LotteryAdminLaunchPage,
  LotteryLaunchPage,
} from './pages/Lottery/EmbedPage';
import OAuth2Callback from './components/auth/OAuth2Callback';
import SetupCheck from './components/layout/SetupCheck';

const User = lazyPage(() => import('./pages/User'));
const NotFound = lazyPage(() => import('./pages/NotFound'));
const Forbidden = lazyPage(() => import('./pages/Forbidden'));
const Setting = lazyPage(() => import('./pages/Setting'));
const Channel = lazyPage(() => import('./pages/Channel'));
const Token = lazyPage(() => import('./pages/Token'));
const Redemption = lazyPage(() => import('./pages/Redemption'));
const TopUp = lazyPage(() => import('./pages/TopUp'));
const Log = lazyPage(() => import('./pages/Log'));
const Chat = lazyPage(() => import('./pages/Chat'));
const Chat2Link = lazyPage(() => import('./pages/Chat2Link'));
const MjProxy = lazyPage(() => import('./pages/Midjourney'));
const Pricing = lazyPage(() => import('./pages/Pricing'));
const Task = lazyPage(() => import('./pages/Task'));
const ModelPage = lazyPage(() => import('./pages/Model'));
const ModelDeploymentPage = lazyPage(() => import('./pages/ModelDeployment'));
const Playground = lazyPage(() => import('./pages/Playground'));
const Subscription = lazyPage(() => import('./pages/Subscription'));
const Setup = lazyPage(() => import('./pages/Setup'));
const DailyRanking = lazyPage(() => import('./pages/DailyRanking'));
const RegisterForm = lazyPage(() => import('./components/auth/RegisterForm'));
const LoginForm = lazyPage(() => import('./components/auth/LoginForm'));
const PasswordResetForm = lazyPage(() => import('./components/auth/PasswordResetForm'));
const PasswordResetConfirm = lazyPage(() => import('./components/auth/PasswordResetConfirm'));
const PersonalSetting = lazyPage(() => import('./components/settings/PersonalSetting'));
const Home = lazyPage(() => import('./pages/Home'));
const Dashboard = lazyPage(() => import('./pages/Dashboard'));
const Overview = lazyPage(() => import('./pages/Overview'));
const PromptAudit = lazyPage(() => import('./pages/PromptAudit'));
const About = lazyPage(() => import('./pages/About'));
const UserAgreement = lazyPage(() => import('./pages/UserAgreement'));
const PrivacyPolicy = lazyPage(() => import('./pages/PrivacyPolicy'));
const Invite = lazyPage(() => import('./pages/Invite'));
const UserTicketList = lazyPage(() => import('./pages/Ticket/UserTicketList'));
const AdminTicketList = lazyPage(() => import('./pages/Ticket/AdminTicketList'));
const TicketChatDetail = lazyPage(() => import('./pages/Ticket/TicketChatDetail'));
const Health = lazyPage(() => import('./pages/Health'));
const InvoiceCenter = lazyPage(() => import('./pages/Invoice'));
const AdminInvoicePage = lazyPage(() => import('./pages/Invoice/AdminInvoicePage'));

// 控制台里最常点的几页
const CONSOLE_PAGES = [Token, Log, Dashboard, TopUp];

function DynamicOAuth2Callback() {
  const { provider } = useParams();
  return <OAuth2Callback type={provider} />;
}

function App() {
  const location = useLocation();
  const [statusState] = useContext(StatusContext);

  const inConsole = location.pathname.startsWith('/console');
  useEffect(
    () => (inConsole ? preloadPages(CONSOLE_PAGES) : undefined),
    [inConsole],
  );

  // 获取模型广场权限配置
  const pricingRequireAuth = useMemo(() => {
    const headerNavModulesConfig = statusState?.status?.HeaderNavModules;
    if (headerNavModulesConfig) {
      try {
        const modules = JSON.parse(headerNavModulesConfig);

        // 处理向后兼容性：如果pricing是boolean，默认不需要登录
        if (typeof modules.pricing === 'boolean') {
          return false; // 默认不需要登录鉴权
        }

        // 如果是对象格式，使用requireAuth配置
        return modules.pricing?.requireAuth === true;
      } catch (error) {
        console.error('解析顶栏模块配置失败:', error);
        return false; // 默认不需要登录
      }
    }
    return false; // 默认不需要登录
  }, [statusState?.status?.HeaderNavModules]);

  // 获取渠道状态权限配置
  const healthRequireAuth = useMemo(() => {
    const headerNavModulesConfig = statusState?.status?.HeaderNavModules;
    if (headerNavModulesConfig) {
      try {
        const modules = JSON.parse(headerNavModulesConfig);
        if (typeof modules.health === 'boolean' || modules.health === undefined) {
          return false;
        }
        return modules.health?.requireAuth === true;
      } catch (error) {
        return false;
      }
    }
    return false;
  }, [statusState?.status?.HeaderNavModules]);

  return (
    <SetupCheck>
      <Routes>
        <Route
          path='/'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <Home />
            </Suspense>
          }
        />
        <Route
          path='/setup'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <Setup />
            </Suspense>
          }
        />
        <Route
          path='/forbidden'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <Forbidden />
            </Suspense>
          }
        />
        <Route
          path='/console/models'
          element={
            <AdminRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <ModelPage />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path='/console/deployment'
          element={
            <AdminRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <ModelDeploymentPage />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path='/console/subscription'
          element={
            <AdminRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Subscription />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path='/console/channel'
          element={
            <AdminRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Channel />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path='/console/token'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Token />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/playground'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Playground />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/redemption'
          element={
            <AdminRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Redemption />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path='/console/lottery'
          element={
            <PrivateRoute>
              <LotteryLaunchPage />
            </PrivateRoute>
          }
        />
        <Route
          path='/console/lottery-admin'
          element={
            <AdminRoute>
              <LotteryAdminLaunchPage />
            </AdminRoute>
          }
        />
        <Route
          path='/console/user'
          element={
            <AdminRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <User />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path='/console/affiliate-rebates'
          element={<Navigate to='/console/invite?tab=records' replace />}
        />
        <Route
          path='/user/reset'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <PasswordResetConfirm />
            </Suspense>
          }
        />
        <Route
          path='/login'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <AuthRedirect>
                <LoginForm />
              </AuthRedirect>
            </Suspense>
          }
        />
        <Route
          path='/register'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <AuthRedirect>
                <RegisterForm />
              </AuthRedirect>
            </Suspense>
          }
        />
        <Route
          path='/reset'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <PasswordResetForm />
            </Suspense>
          }
        />
        <Route
          path='/oauth/github'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <OAuth2Callback type='github'></OAuth2Callback>
            </Suspense>
          }
        />
        <Route
          path='/oauth/discord'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <OAuth2Callback type='discord'></OAuth2Callback>
            </Suspense>
          }
        />
        <Route
          path='/oauth/oidc'
          element={
            <Suspense fallback={<Loading></Loading>}>
              <OAuth2Callback type='oidc'></OAuth2Callback>
            </Suspense>
          }
        />
        <Route
          path='/oauth/linuxdo'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <OAuth2Callback type='linuxdo'></OAuth2Callback>
            </Suspense>
          }
        />
        <Route
          path='/oauth/:provider'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <DynamicOAuth2Callback />
            </Suspense>
          }
        />
        <Route
          path='/console/prompt-audit'
          element={
            <AdminRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <PromptAudit />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path='/console/setting'
          element={
            <AdminRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Setting />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path='/console/personal'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <PersonalSetting />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/invite'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Invite />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/ticket'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <UserTicketList />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/ticket/:id'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <TicketChatDetail mode='user' />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/ticket-admin'
          element={
            <AdminRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <AdminTicketList />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path='/console/ticket-admin/:id'
          element={
            <AdminRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <TicketChatDetail mode='admin' />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path='/console/invoice'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <InvoiceCenter />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/invoice-admin'
          element={
            <AdminRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <AdminInvoicePage />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path='/console/topup'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <TopUp />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/log'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Log />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/health'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Health />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/daily-ranking'
          element={
            <AdminRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <DailyRanking />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path='/console'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Overview />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/dashboard'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Dashboard />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/midjourney'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <MjProxy />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/console/task'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Task />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='/pricing'
          element={
            pricingRequireAuth ? (
              <PrivateRoute>
                <Suspense
                  fallback={<Loading></Loading>}
                  key={location.pathname}
                >
                  <Pricing />
                </Suspense>
              </PrivateRoute>
            ) : (
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Pricing />
              </Suspense>
            )
          }
        />
        <Route
          path='/health'
          element={
            healthRequireAuth ? (
              <PrivateRoute>
                <Suspense
                  fallback={<Loading></Loading>}
                  key={location.pathname}
                >
                  <Health />
                </Suspense>
              </PrivateRoute>
            ) : (
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Health />
              </Suspense>
            )
          }
        />
        <Route
          path='/about'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <About />
            </Suspense>
          }
        />
        <Route
          path='/user-agreement'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <UserAgreement />
            </Suspense>
          }
        />
        <Route
          path='/privacy-policy'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <PrivacyPolicy />
            </Suspense>
          }
        />
        <Route
          path='/console/chat/:id?'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <Chat />
            </Suspense>
          }
        />
        {/* 方便使用chat2link直接跳转聊天... */}
        <Route
          path='/chat2link'
          element={
            <PrivateRoute>
              <Suspense fallback={<Loading></Loading>} key={location.pathname}>
                <Chat2Link />
              </Suspense>
            </PrivateRoute>
          }
        />
        <Route
          path='*'
          element={
            <Suspense fallback={<Loading></Loading>} key={location.pathname}>
              <NotFound />
            </Suspense>
          }
        />
      </Routes>
    </SetupCheck>
  );
}

export default App;
