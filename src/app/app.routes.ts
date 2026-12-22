import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { adminGuard } from './core/guards/admin.guard';
import { guestGuard } from './core/guards/guest.guard';

export const routes: Routes = [
  { path: '', redirectTo: '/login', pathMatch: 'full' },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/login/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/register/register.page').then((m) => m.RegisterPage),
  },
  {
    path: 'recover',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/recover/recover.page').then((m) => m.RecoverPage),
  },
  {
    path: 'about',
    loadComponent: () =>
      import('./features/about/about.page').then((m) => m.AboutPage),
  },
  {
    path: 'admin',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./features/admin/admin-layout/admin-layout.page').then(
        (m) => m.AdminLayoutPage,
      ),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'overview' },
      {
        path: 'overview',
        loadComponent: () =>
          import('./features/admin/admin-overview/admin-overview.page').then(
            (m) => m.AdminOverviewPage,
          ),
      },
      {
        path: 'users',
        loadComponent: () =>
          import('./features/admin/admin-users/admin-users.page').then(
            (m) => m.AdminUsersPage,
          ),
      },
      {
        path: 'messages',
        loadComponent: () =>
          import('./features/admin/admin-messages/admin-messages.page').then(
            (m) => m.AdminMessagesPage,
          ),
      },
    ],
  },
  {
    path: 'crypto',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/crypto/crypto.page').then((m) => m.CryptoPage),
  },
  {
    path: 'settings/preferences',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/settings/preferences/preferences.page').then((m) => m.PreferencesPage),
  },
  {
    path: 'settings',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/settings/settings.page').then((m) => m.SettingsPage),
  },
  {
    path: 'account',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/auth/account/account.page').then((m) => m.AccountPage),
  },
  {
    path: 'conversations',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/chat/conversation-list/conversation-list.page').then(
        (m) => m.ConversationListPage,
      ),
  },
  {
    path: 'conversations/:userId',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/chat/conversation-view/conversation-view.page').then(
        (m) => m.ConversationViewPage,
      ),
  },
  {
    path: 'users/search',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/users/user-search/user-search.page').then(
        (m) => m.UserSearchPage,
      ),
  },
  {
    path: 'users/:userId',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/users/user-profile/user-profile.page').then(
        (m) => m.UserProfilePage,
      ),
  },
  { path: '**', redirectTo: '/login' },
];
