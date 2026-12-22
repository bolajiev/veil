import { emptyTask, task } from 'hardhat/config';
import { definePlugin } from 'hardhat/plugins';
import type { HardhatPlugin } from 'hardhat/types/plugins';

const templateTasks: HardhatPlugin = definePlugin({
  id: 'veil-tasks',
  tasks: [
    task('accounts', 'Prints the accounts exposed by the selected network')
      .setAction(() => import('./actions/accounts.js'))
      .build(),
    emptyTask(['veil'], 'VEIL deployment and demo tasks').build(),
    task(['veil', 'deploy-registry'], 'Deploys the VeilRegistry for the configured quote token')
      .setAction(() => import('./actions/deploy-registry.js'))
      .build(),
    task(
      ['veil', 'seed-demo'],
      'Deploys and registers a demo VeilLaunch, then places encrypted bids from funded demo bidders',
    )
      .setAction(() => import('./actions/seed-demo.js'))
      .build(),
    task(['veil', 'close-settle'], 'Closes an ended launch and settles it with a public decryption proof')
      .setAction(() => import('./actions/close-settle.js'))
      .build(),
    task(['veil', 'claim-demo'], 'Claims every seeded demo bid and withdraws unsold tokens')
      .setAction(() => import('./actions/claim-demo.js'))
      .build(),
  ],
});

export default templateTasks;
