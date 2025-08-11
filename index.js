import { chromium, firefox, webkit } from "playwright";

const CALENDLY_BASE = process.env.CALENDLY_BASE;
const FULL_NAME = process.env.FULL_NAME;
const EMAIL = process.env.EMAIL;
const DOCUMENT_ID = process.env.DOCUMENT_ID;
const TIMEZONE = process.env.TIMEZONE;
const TZ_OFFSET = process.env.TZ_OFFSET;
const TARGET_HOUR = process.env.TARGET_HOUR; // optional
const TARGET_DATE = process.env.TARGET_DATE; // optional
const BROWSER_TYPE = process.env.BROWSER_TYPE || "firefox"; // chromium, firefox, webkit

function validateEnv() {
    const requiredVars = [
        "CALENDLY_BASE",
        "FULL_NAME",
        "EMAIL",
        "DOCUMENT_ID",
        "TIMEZONE",
        "TZ_OFFSET",
    ];
    for (const varName of requiredVars) {
        if (!process.env[varName]) {
            throw new Error(`Missing env var: ${varName}`);
        }
    }

    if (!/^[+-]\d{2}:\d{2}$/.test(TZ_OFFSET)) {
        throw new Error(
            `Invalid TZ_OFFSET format: ${TZ_OFFSET}. Expected format "+HH:MM" or "-HH:MM"`
        );
    }

    try {
        new Intl.DateTimeFormat("en-US", { timeZone: TIMEZONE }).format(
            new Date()
        );
    } catch (err) {
        throw new Error(`Invalid TIMEZONE: ${TIMEZONE}`);
    }
}

validateEnv();

function getBogotaNextDateParts() {
    const now = new Date();
    const fmt = new Intl.DateTimeFormat("en-CA", {
        timeZone: TIMEZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    });
    const parts = Object.fromEntries(
        fmt.formatToParts(now).map((p) => [p.type, p.value])
    );
    const yyyy = parts.year,
        mm = parts.month,
        dd = parts.day;

    const midnightLocal = new Date(`${yyyy}-${mm}-${dd}T00:00:00${TZ_OFFSET}`);
    const nextLocal = new Date(midnightLocal.getTime() + 24 * 60 * 60 * 1000);

    const fmt2 = new Intl.DateTimeFormat("en-CA", {
        timeZone: "UTC",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    });
    const n = Object.fromEntries(
        fmt2.formatToParts(nextLocal).map((p) => [p.type, p.value])
    );
    return { yyyy: n.year, mm: n.month, dd: n.day };
}

function isSaturday(dateStr) {
    const d = new Date(`${dateStr}T00:00:00${TZ_OFFSET}`);
    const weekday = new Intl.DateTimeFormat("en-US", {
        timeZone: TIMEZONE,
        weekday: "long",
    }).format(d);
    return /^saturday$/i.test(weekday);
}

function resolveTargetHour(dateStr) {
    if (TARGET_HOUR) return TARGET_HOUR;
    return isSaturday(dateStr) ? "08:00" : "06:00";
}

function buildCalendlyUrl() {
    let date;
    if (TARGET_DATE && /^\d{4}-\d{2}-\d{2}$/.test(TARGET_DATE)) {
        date = TARGET_DATE;
    } else {
        const { yyyy, mm, dd } = getBogotaNextDateParts();
        date = `${yyyy}-${mm}-${dd}`;
    }
    const hour = resolveTargetHour(date);
    const month = date.slice(0, 7);
    const start = `${date}T${hour}:00${TZ_OFFSET}`;
    const url = `${CALENDLY_BASE}/${start}?month=${month}&date=${date}`;
    return { url, date, hour };
}

async function main() {
    const { url, date, hour } = buildCalendlyUrl();

    // Select browser based on BROWSER_TYPE
    let browserEngine;
    let launchOptions = {
        headless: false, // Changed to visible for better success rate
        slowMo: 50, // Add small delays between actions
    };

    switch (BROWSER_TYPE.toLowerCase()) {
        case "firefox":
            browserEngine = firefox;
            console.log("Using Firefox browser");
            launchOptions.firefoxUserPrefs = {
                "dom.webdriver.enabled": false,
                useAutomationExtension: false,
                "general.platform.override": "Win32",
                "general.useragent.override":
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0",
            };
            break;
        case "webkit":
            browserEngine = webkit;
            console.log("Using WebKit browser");
            break;
        case "chromium":
        default:
            browserEngine = chromium;
            console.log("Using Chromium browser");
            launchOptions.args = [
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--disable-blink-features=AutomationControlled",
                "--disable-features=VizDisplayCompositor",
                "--start-maximized",
            ];
            break;
    }

    const browser = await browserEngine.launch(launchOptions);

    // Browser-specific context configuration
    let contextOptions = {
        locale: "es-CO", // More specific locale for Colombia
        timezoneId: TIMEZONE,
        viewport: { width: 1920, height: 1080 }, // More common resolution
        permissions: ["geolocation"],
        geolocation: { latitude: 7.1193, longitude: -73.1227 }, // Bucaramanga coordinates
        colorScheme: "light",
    };

    // Set user agent based on browser type
    switch (BROWSER_TYPE.toLowerCase()) {
        case "firefox":
            contextOptions.userAgent =
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0";
            break;
        case "webkit":
            contextOptions.userAgent =
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15";
            break;
        case "chromium":
        default:
            contextOptions.userAgent =
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
            contextOptions.extraHTTPHeaders = {
                Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
                "Accept-Language": "es-CO,es-419;q=0.9,es;q=0.8,en;q=0.7",
                "Accept-Encoding": "gzip, deflate, br",
                DNT: "1",
                Connection: "keep-alive",
                "Upgrade-Insecure-Requests": "1",
            };
            break;
    }

    const context = await browser.newContext(contextOptions);

    const page = await context.newPage();

    // Add stealth techniques (browser-specific)
    if (BROWSER_TYPE.toLowerCase() !== "firefox") {
        await page.addInitScript(() => {
            // Remove webdriver property
            Object.defineProperty(navigator, "webdriver", {
                get: () => undefined,
            });

            // Mock plugins
            Object.defineProperty(navigator, "plugins", {
                get: () => [1, 2, 3, 4, 5],
            });

            // Mock languages
            Object.defineProperty(navigator, "languages", {
                get: () => ["es-CO", "es", "en"],
            });
        });
    }

    console.log(`Navigating to: ${url}`);
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });

    // Wait a bit to simulate human behavior
    await page.waitForTimeout(Math.random() * 2000 + 1000);

    // Log page title and check if page loaded correctly
    const pageTitle = await page.title();
    console.log(`Page loaded: ${pageTitle}`);

    // Check if we're on the right page
    if (page.url().includes("calendly.com")) {
        console.log("Successfully loaded Calendly page");
    } else {
        console.warn(`Unexpected URL: ${page.url()}`);
    }

    try {
        await page.waitForSelector('form button[type="submit"]', {
            timeout: 60000,
        });
        console.log("Submit button found");
    } catch (e) {
        console.warn(
            "Submit button selector not found within 60s; proceeding with fallbacks"
        );

        // Log all buttons on the page for debugging
        const buttons = await page.locator("button").all();
        console.log(`Found ${buttons.length} buttons on the page`);
        for (let i = 0; i < Math.min(buttons.length, 5); i++) {
            const buttonText = await buttons[i].textContent();
            console.log(`Button ${i + 1}: "${buttonText}"`);
        }
    }

    // Human-like typing with delays for full name (with retry logic)
    console.log("Filling full name field...");
    let fullNameFilled = false;
    let attempts = 0;
    const maxAttempts = 3;

    while (!fullNameFilled && attempts < maxAttempts) {
        attempts++;
        console.log(`Full name attempt ${attempts}/${maxAttempts}`);

        try {
            const fullNameInput = page.locator("#full_name_input");
            if ((await fullNameInput.count()) > 0) {
                // Clear field first
                await fullNameInput.click();
                await page.waitForTimeout(300);
                await fullNameInput.clear();
                await page.waitForTimeout(200);

                // Fill with typing simulation
                await fullNameInput.type(FULL_NAME, { delay: 150 });
                await page.waitForTimeout(500);

                // Verify it was filled
                const currentValue = await fullNameInput.inputValue();
                console.log(`Full name current value: "${currentValue}"`);

                if (currentValue === FULL_NAME) {
                    fullNameFilled = true;
                    console.log("Full name successfully filled");
                } else {
                    console.log(
                        `Full name value mismatch. Expected: "${FULL_NAME}", Got: "${currentValue}"`
                    );
                    // Try alternative approach
                    await fullNameInput.fill(FULL_NAME);
                    await page.waitForTimeout(500);

                    const retryValue = await fullNameInput.inputValue();
                    if (retryValue === FULL_NAME) {
                        fullNameFilled = true;
                        console.log("Full name filled on retry");
                    }
                }
            } else {
                // Fallback selector
                await page.click('input[name="full_name"]');
                await page.waitForTimeout(300);
                await page.fill('input[name="full_name"]', FULL_NAME, {
                    delay: 100,
                });

                const currentValue = await page.inputValue(
                    'input[name="full_name"]'
                );
                if (currentValue === FULL_NAME) {
                    fullNameFilled = true;
                    console.log("Full name filled with fallback selector");
                }
            }
        } catch (error) {
            console.log(
                `Full name attempt ${attempts} failed: ${error.message}`
            );
        }

        if (!fullNameFilled && attempts < maxAttempts) {
            console.log("Waiting before retry...");
            await page.waitForTimeout(1000);
        }
    }

    if (!fullNameFilled) {
        throw new Error(
            "Failed to fill full name field after multiple attempts"
        );
    }

    await page.waitForTimeout(Math.random() * 1000 + 500);

    const emailInput = page.locator("#email_input");
    if ((await emailInput.count()) > 0) {
        await emailInput.click();
        await page.waitForTimeout(300);
        await emailInput.fill(EMAIL, { delay: 100 });
    } else {
        await page.click('input[name="email"]');
        await page.waitForTimeout(300);
        await page.fill('input[name="email"]', EMAIL, { delay: 100 });
    }

    await page.waitForTimeout(Math.random() * 1000 + 500);

    const docLabel = page
        .locator("label")
        .filter({ hasText: /Número\s*de\s*documento/i })
        .first();
    await docLabel.waitFor({ state: "attached", timeout: 60000 });
    const docInputId = await docLabel.getAttribute("for");
    let docSelector = null;
    if (docInputId) {
        const escaped = String(docInputId).replace(/"/g, '\\"');
        docSelector = `[id="${escaped}"]`;
    } else {
        const hasQuestion0 =
            (await page.locator('input[name="question_0"]').count()) > 0;
        if (hasQuestion0) docSelector = 'input[name="question_0"]';
    }
    if (!docSelector) {
        throw new Error(
            'No se pudo identificar el input del documento por label ni por name="question_0".'
        );
    }

    // Human-like document ID filling
    await page.click(docSelector);
    await page.waitForTimeout(400);
    await page.fill(docSelector, DOCUMENT_ID, { delay: 120 });

    // Wait before submitting to simulate user reading/reviewing
    await page.waitForTimeout(Math.random() * 2000 + 1500);

    // Verify all fields are properly filled before submitting
    console.log("Verifying form fields before submission...");

    const fullNameValue = await page
        .inputValue("#full_name_input")
        .catch(() =>
            page.inputValue('input[name="full_name"]').catch(() => "")
        );
    const emailValue = await page
        .inputValue("#email_input")
        .catch(() => page.inputValue('input[name="email"]').catch(() => ""));
    const docValue = await page.inputValue(docSelector).catch(() => "");

    console.log(`Full Name: "${fullNameValue}"`);
    console.log(`Email: "${emailValue}"`);
    console.log(`Document: "${docValue}"`);

    // Check for validation errors
    const validationErrors = await page
        .locator('[aria-invalid="true"], .error, .invalid')
        .count();
    console.log(`Validation errors found: ${validationErrors}`);

    if (validationErrors > 0) {
        console.log("Found validation errors, investigating...");
        const errorElements = await page
            .locator('[aria-invalid="true"], .error, .invalid')
            .all();
        for (let i = 0; i < errorElements.length; i++) {
            const errorText = await errorElements[i].textContent();
            const errorId = await errorElements[i].getAttribute("id");
            const tagName = await errorElements[i].evaluate((el) => el.tagName);
            const name = await errorElements[i].getAttribute("name");
            console.log(
                `Error ${
                    i + 1
                }: ${errorText} (tag: ${tagName}, id: ${errorId}, name: ${name})`
            );
        }

        // If full name has validation error, try to fix it
        const fullNameError = await page
            .locator('#full_name_input[aria-invalid="true"]')
            .count();
        if (fullNameError > 0) {
            console.log(
                "Full name field has validation error, attempting to fix..."
            );
            const fullNameInput = page.locator("#full_name_input");
            await fullNameInput.click();
            await page.waitForTimeout(200);
            await fullNameInput.clear();
            await page.waitForTimeout(200);
            await fullNameInput.type(FULL_NAME, { delay: 100 });
            await page.waitForTimeout(500);

            // Trigger blur event to validate
            await page.evaluate(() => {
                const input = document.querySelector("#full_name_input");
                if (input) {
                    input.blur();
                    input.focus();
                }
            });
            await page.waitForTimeout(1000);

            const newValue = await fullNameInput.inputValue();
            console.log(`Full name after fix attempt: "${newValue}"`);
        }
    }

    let capturedInviteesPayload = null;
    const requestListener = (req) => {
        if (capturedInviteesPayload !== null) return;
        if (req.method() === "POST" && req.url().includes("invitees")) {
            const body = req.postData();
            try {
                capturedInviteesPayload = JSON.parse(body || "{}");
            } catch {
                capturedInviteesPayload = body;
            }
            console.log(
                "Captured invitees payload (real):\n" +
                    JSON.stringify(capturedInviteesPayload, null, 2)
            );
            page.off("request", requestListener);
        }
    };
    page.on("request", requestListener);

    const clickSubmit = async () => {
        console.log("Starting submit process...");

        // Wait for any loading states to complete
        console.log("Waiting for form to be ready...");

        // Wait for button to not have "Cargando" state
        try {
            await page.waitForFunction(
                () => {
                    const submitBtn = document.querySelector(
                        'button[type="submit"]'
                    );
                    if (!submitBtn) return false;
                    const ariaLabel = submitBtn.getAttribute("aria-label");
                    const isLoading =
                        ariaLabel &&
                        (ariaLabel.includes("Cargando") ||
                            ariaLabel.includes("Loading"));
                    console.log(
                        `Button aria-label: ${ariaLabel}, isLoading: ${isLoading}`
                    );
                    return !isLoading;
                },
                { timeout: 30000 }
            );
            console.log("Button is ready (not loading)");
        } catch (e) {
            console.log(
                "Button still loading after timeout, proceeding anyway..."
            );
        }

        // Additional wait for form stability
        await page.waitForTimeout(2000);

        // Try multiple approaches to submit
        let submitSuccess = false;

        // Approach 1: Try normal click
        try {
            console.log("Approach 1: Normal button click");
            const submitBtn = page.locator('button[type="submit"]');
            await submitBtn.waitFor({ state: "visible", timeout: 10000 });

            // Check if button is actually enabled
            const isEnabled = await submitBtn.isEnabled();
            const isVisible = await submitBtn.isVisible();
            console.log(`Button enabled: ${isEnabled}, visible: ${isVisible}`);

            if (!isEnabled) {
                console.log("Button is not enabled, checking why...");
                // Check if form is valid
                const formValid = await page.evaluate(() => {
                    const form = document.querySelector("form");
                    return form ? form.checkValidity() : false;
                });
                console.log(`Form valid: ${formValid}`);
            }

            // Simulate mouse movement before clicking
            await page.mouse.move(
                Math.random() * 100 + 400,
                Math.random() * 100 + 300
            );
            await page.waitForTimeout(200);

            await submitBtn.hover();
            await page.waitForTimeout(500);

            // Try click without force first
            await submitBtn.click();
            submitSuccess = true;
            console.log("Normal click successful");

            // Wait a moment to see if anything happens
            await page.waitForTimeout(2000);

            // Check if page state changed
            const newTitle = await page.title();
            const newUrl = page.url();
            console.log(`After click - Title: ${newTitle}, URL: ${newUrl}`);
        } catch (e) {
            console.log(`Normal click failed: ${e.message}`);

            // Try force click as fallback
            try {
                console.log("Trying force click...");
                const submitBtn = page.locator('button[type="submit"]');
                await submitBtn.click({ force: true });
                submitSuccess = true;
                console.log("Force click successful");
            } catch (forceError) {
                console.log(`Force click also failed: ${forceError.message}`);
            }
        }

        // Approach 2: JavaScript click if normal click failed
        if (!submitSuccess) {
            try {
                console.log("Approach 2: JavaScript click");
                await page.evaluate(() => {
                    const submitBtn = document.querySelector(
                        'button[type="submit"]'
                    );
                    if (submitBtn) {
                        submitBtn.click();
                        return true;
                    }
                    return false;
                });
                submitSuccess = true;
                console.log("JavaScript click successful");
            } catch (e) {
                console.log(`JavaScript click failed: ${e.message}`);
            }
        }

        // Approach 3: Form submission if button clicks failed
        if (!submitSuccess) {
            try {
                console.log("Approach 3: Form submission");
                await page.evaluate(() => {
                    const form = document.querySelector("form");
                    if (form) {
                        form.submit();
                        return true;
                    }
                    return false;
                });
                submitSuccess = true;
                console.log("Form submission successful");
            } catch (e) {
                console.log(`Form submission failed: ${e.message}`);
            }
        }

        // Approach 4: Dispatch submit event
        if (!submitSuccess) {
            try {
                console.log("Approach 4: Dispatch submit event");
                await page.evaluate(() => {
                    const form = document.querySelector("form");
                    if (form) {
                        const submitEvent = new Event("submit", {
                            bubbles: true,
                            cancelable: true,
                        });
                        form.dispatchEvent(submitEvent);
                        return true;
                    }
                    return false;
                });
                console.log("Submit event dispatched");
            } catch (e) {
                console.log(`Submit event dispatch failed: ${e.message}`);
            }
        }

        console.log(`Submit attempts completed. Success: ${submitSuccess}`);
    };

    console.log("Attempting to submit form...");

    // Add more debugging and flexibility
    let inviteesResponse = null;
    let submitError = null;

    try {
        // Start listening for the response first
        const responsePromise = page.waitForResponse(
            (res) => {
                console.log(
                    `Response received: ${res.url()} - ${res
                        .request()
                        .method()}`
                );
                return (
                    res.url().includes("invitees") &&
                    res.request().method() === "POST"
                );
            },
            { timeout: 60000 } // Increased timeout even more
        );

        // Then trigger the submit
        await clickSubmit();

        // Wait for the response
        console.log("Waiting for invitees response...");
        inviteesResponse = await responsePromise;
        console.log("Invitees response received!");
        console.log(`Response status: ${inviteesResponse.status()}`);
        console.log(`Response URL: ${inviteesResponse.url()}`);
    } catch (error) {
        console.log(
            "Failed to get invitees response, but form was submitted. Checking for success indicators..."
        );
        submitError = error;

        // Don't try to click again - the form was already submitted
        // Just wait for potential URL changes or other success indicators
        console.log("Waiting for potential success indicators...");
        console.log(`Error details: ${error.message}`);
        await page.waitForTimeout(8000);

        // Check current page state
        const pageTitle = await page.title();
        console.log(`Page title after timeout: ${pageTitle}`);
        const currentUrlAfterTimeout = page.url();
        console.log(`URL after timeout: ${currentUrlAfterTimeout}`);
    }

    let responseStatus = null;
    let responseBody = null;

    if (inviteesResponse) {
        responseStatus = inviteesResponse.status();
        try {
            const contentType =
                inviteesResponse.headers()["content-type"] || "";
            if (contentType.includes("application/json")) {
                responseBody = await inviteesResponse.json();
            } else {
                try {
                    responseBody = await inviteesResponse.json();
                } catch (err) {
                    console.warn(
                        `Non-JSON response from invitees endpoint (content-type: ${contentType}). Capturing text instead.`
                    );
                    responseBody = await inviteesResponse.text();
                }
            }
        } catch (err) {
            console.warn("Failed to parse invitees response body:", err);
        }
    } else {
        console.log(
            "No invitees response received, checking for success by URL change..."
        );
    }

    // Wait for URL change or confirmation page
    console.log("Waiting for URL change or confirmation...");
    const urlChanged = await page
        .waitForURL("**/confirmation**", { timeout: 30000 })
        .then(() => true)
        .catch(() => {
            console.log("No confirmation URL detected within timeout");
            return false;
        });

    const currentUrl = page.url();
    console.log(`Current URL: ${currentUrl}`);

    // Also check for success messages or other indicators on the page
    let hasSuccessMessage = false;
    try {
        // Look for success indicators on the page
        const successIndicators = [
            'text="¡Listo!"',
            'text="Scheduled"',
            'text="Confirmado"',
            'text="Thank you"',
            'text="Gracias"',
            '[data-testid="confirmation"]',
            ".confirmation",
            ".success",
        ];

        for (const indicator of successIndicators) {
            const count = await page.locator(indicator).count();
            if (count > 0) {
                console.log(`Found success indicator: ${indicator}`);
                hasSuccessMessage = true;
                break;
            }
        }
    } catch (e) {
        console.log("Error checking for success messages:", e.message);
    }

    const success =
        (responseStatus && responseStatus >= 200 && responseStatus < 300) ||
        currentUrl.includes("confirmation") ||
        currentUrl.includes("scheduled") ||
        currentUrl.includes("success") ||
        urlChanged ||
        hasSuccessMessage;

    console.log(
        JSON.stringify(
            {
                url,
                date,
                hour,
                submittedAt: new Date().toISOString(),
                success,
                finalUrl: page.url(),
                inviteesResponseStatus: responseStatus,
                inviteesResponseBody: responseBody,
                capturedPayload: capturedInviteesPayload,
            },
            null,
            2
        )
    );

    await browser.close();
}

main().catch((err) => {
    console.error("ERROR", err);
    process.exit(1);
});
