import { defineComponent } from 'vue';
import { type Router, type RouterHistory, createRouter, createWebHashHistory } from 'vue-router';

const EmptyRoute = defineComponent({
  name: 'EmptyRoute',
  render: () => null,
});

export function createAppRouter(history: RouterHistory = createWebHashHistory()): Router {
  return createRouter({
    history,
    routes: [
      {
        path: '/:pathMatch(.*)*',
        name: 'root',
        component: EmptyRoute,
      },
    ],
  });
}
