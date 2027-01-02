# Try larger models on a borrowed machine

Most home computers can't hold the larger models. These steps try them on someone else's machine, with the [invented test files](../fixtures/work/README.md) only. Never put your own files there.

| Where | Models | Cost | Time |
| --- | --- | --- | --- |
| Kaggle | qwen3.5 27b and 35b | Free, with a phone number | Several hours, in the background |
| Google Cloud | qwen3.5 122b | At most about $12 a run, from the free credit if you have it | Up to 2.5 hours |
| RunPod | All three | About $6, with a $10 minimum | Up to 2 hours 10 minutes |

Costs are estimates from prices listed in October 2026. None of the three has been run from start to end yet. The scripts were tried with stand-ins and with a small model.

## Kaggle

1. Sign in at [kaggle.com](https://www.kaggle.com). In your account's Settings, check your phone number. Without that there is no graphics card and no internet.
2. Download [kaggle-test.ipynb](https://raw.githubusercontent.com/JacksonAndrews17/Halfdoor/main/scripts/kaggle-test.ipynb). If it opens as text, save the page under that name.
3. On Kaggle, press **Create**, **New Notebook**, then **File**, **Import Notebook**, and pick the file. It is private. Leave it so.
4. Open **Settings**. Under **Accelerator** pick **GPU T4 x2**, and turn **Internet** on.
5. Press **Save Version**, pick **Save & Run All (Commit)**, and press **Save**. You can close the tab.
6. Later, open the notebook, then **Output**, and download `results.zip`.

If it ends within a minute, open the log. It says what is missing.

The notebook tests a fixed version of Halfdoor, so that models can be compared fairly. The results say which one, and how the work was asked for: on Kaggle as [plain jobs](../fixtures/work/README.md#two-routes-two-figures), on the other two machines through steps, so don't compare those figures with each other. The speed in the results is that of two T4 cards. It says nothing about a home computer. The results also say how much of each model ran on the cards: "100% GPU" is what you want to see. There is nothing to delete afterward.

## Google Cloud

Nothing is installed on your computer. The commands go into Cloud Shell, a window inside the Google Cloud page.

**1. Upgrade the account.** A free trial account can't use graphics cards. On the [Google Cloud welcome page](https://console.cloud.google.com/welcome), press **Activate**. The rest of your free credit stays, until the trial's original end date. From then on Google charges your card for anything the credit doesn't cover.

**2. Set a budget alert.** Open [Budgets & alerts](https://console.cloud.google.com/billing/budgets), then **Create budget**. Set $15, and untick the boxes for savings and promotions, so that use paid by the credit counts too. The alert is an email and can be hours late. It doesn't stop anything.

**3. Ask for the graphics card.** Open [Compute Engine](https://console.cloud.google.com/compute/instances) once and press **Enable**. Then open [Quotas & System Limits](https://console.cloud.google.com/iam-admin/quotas). Ask for two, each with a new value of 1:

- **GPUs (all regions)**
- **NVIDIA RTX PRO 6000** in **us-central1**. Not the one that says "preemptible".

Tick the line, press **Edit**, type 1 and send it. If you have to give a reason: "One short test of an open language model, about two hours." Google answers by email, and may say no to a new account. Then use RunPod.

**4. Look first.** Press the Cloud Shell button (`>_`) at the top right of the page, and paste:

```
curl -fsSL https://raw.githubusercontent.com/JacksonAndrews17/Halfdoor/main/scripts/google-test.sh -o google-test.sh && bash google-test.sh check
```

This makes nothing and costs nothing. It says whether the card is allowed.

**5. Start.**

```
bash google-test.sh start
```

It shows the highest cost and waits for you to type `yes`. To see that everything works before the full run, put `TRY=1 ` in front: that uses one file of each kind, but it still downloads the 81 GB model.

Keep the tab open if you can. When the test ends, the script saves the results and deletes the machine, which saves money. If the tab closed, open Cloud Shell again and paste:

```
bash google-test.sh results
```

**6. Check that it's gone.** Always do this, also if the test failed:

```
bash google-test.sh gone
```

It should say "Nothing is left". You can also look at [VM instances](https://console.cloud.google.com/compute/instances) and [Disks](https://console.cloud.google.com/compute/disks). Both should be empty. A day later, look at [Billing](https://console.cloud.google.com/billing) to see that the credit paid for it.

**What stops the cost.** Google itself deletes the machine and its disk 150 minutes after the start, even if the script breaks. If Google doesn't confirm that rule, the script deletes the machine at once. The machine holds no key to your account, so it can't delete itself sooner. That is why an open tab saves money. There is one gap: if the machine breaks down by itself, its disk can stay and cost a few cents an hour. Step 6 shows it, and `results` removes it.

## RunPod

1. Make an account at [runpod.io](https://www.runpod.io) and add $10. Leave automatic payment off.
2. Under **Pods**, press **Deploy** and pick **Secure Cloud** and one **RTX PRO 6000** (96 GB).
3. Pick the template **Runpod Pytorch 2.8.0**, a container disk of 200 GB and a volume disk of 0. Deploy it.
4. Under **Connect**, enable the web terminal and open it. Paste:

```
curl -fsSL https://raw.githubusercontent.com/JacksonAndrews17/Halfdoor/main/scripts/cloud-test.sh -o t.sh && bash t.sh
```

5. Once it says "Started", you can close the tab. To look again: `tail -n 200 -f /root/cloud-test.log`
6. At "Finished", copy the results within 15 minutes. Then the machine deletes itself.
7. Look under **Pods** that it's gone. If not, or if it said "Nothing was started", delete it there.
