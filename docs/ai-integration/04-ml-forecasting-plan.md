# 04 - Machine Learning & Forecasting Plan: MedStock AI

## Overview
This document specifies the algorithmic architecture for quantitative inventory forecasting in MedStock AI. It clarifies why an LLM must **not** perform mathematical predictions and outlines the transition from simple statistical smoothing to advanced machine learning models.

---

## Why LLMs Must NOT Replace Mathematical Forecasting
* **Hallucination Risk**: Large Language Models predict token probabilities, not exact arithmetic sums. When given a list of past sales, an LLM will invent believable-sounding but numerically erroneous future demand values.
* **Lack of Determinism**: Running the exact same prompt twice can yield different inventory recommendations, which is unacceptable in clinical supply chain operations.
* **Computational Inefficiency**: Calculating time-series projections with billion-parameter LLMs is hundreds of times slower and more resource-intensive than native statistical algorithms.
* **Appropriate Division of Labor**:
  * **Statistical / ML Engine**: Computes exact numeric forecasts, standard deviations, confidence boundaries, and reorder points.
  * **LLM (Gemini)**: Interprets what those numbers mean for hospital operations, drafts supplier reorder notes, and summarizes risk factors.

---

## Forecasting Problem Domains in MedStock AI

### 1. Medicine Demand Forecasting
* **Objective**: Predict weekly demand ($D_{t+1}, D_{t+2}, \dots, D_{t+4}$) for each active medicine.
* **Challenges**:
  * **Intermittent Demand**: Many specialty medicines have zero sales for weeks followed by sudden spikes (e.g., antivenom, specialized oncology drugs). Classical linear smoothing fails on intermittent demand.
  * **Seasonality**: Respiratory medicines (e.g., Asthalin, Montelukast) peak during winter and monsoon seasons.

### 2. Stock Shortage Prediction
* **Objective**: Predict the exact calendar day stock will hit zero if no reorder arrives.
* **Metric: Days of Inventory Available (DIA)**:
  $$\text{DIA} = \frac{\text{Current Usable Stock}}{\text{Average Daily Demand}}$$
* **Stockout Risk Probability**: Computed by modeling the cumulative lead-time demand distribution against current stock + inbound orders.

### 3. Expiry Risk & Wastage Estimation
* **Objective**: Predict how many units of an active batch will remain unsold before its expiry date.
* **Velocity vs. Shelf-Life Calculation**:
  $$\text{Expected Consumption by Expiry} = \text{Daily Demand Velocity} \times \text{Days Until Expiry}$$
  $$\text{Predicted Wastage Units} = \max(0, \text{Batch Quantity} - \text{Expected Consumption by Expiry})$$
  $$\text{Predicted Financial Loss} = \text{Predicted Wastage Units} \times \text{Purchase Price}$$

### 4. Dynamic Reorder Quantity Optimization
* **Economic Order Quantity with Dynamic Safety Stock**:
  $$\text{Safety Stock} = Z \times \sqrt{L \cdot \sigma_D^2 + D^2 \cdot \sigma_L^2}$$
  where:
  * $Z = 1.65$ (95% clinical service level for life-saving medicines) or $1.28$ (80% for routine OTC items)
  * $D$ = average daily demand
  * $\sigma_D$ = standard deviation of daily demand
  * $L$ = supplier average lead time in days
  * $\sigma_L$ = supplier lead time variance in days

---

## Comparative Model Evaluation

| Approach | Data Needed | Complexity | Deployment | Best Used For |
| :--- | :--- | :--- | :--- | :--- |
| **Holt's Linear Smoothing** *(Current)* | 2–6 weeks | Low | In-process Node.js | Fast baseline for fast-moving routine medicines with trend |
| **Croston's Method** *(Recommended)* | 4–12 weeks | Medium | In-process Node.js | Fast baseline for intermittent/sporadic hospital medicines |
| **Holt-Winters Seasonal** | > 1 year | Medium | In-process Node.js | Fast baseline for medicines with clear seasonal cycles |
| **LightGBM / XGBoost** *(Future ML)* | > 6–12 months | High | Python FastAPI Microservice | Multi-variate (weather, OPD census, day of week, discounts) |
| **Prophet / NeuralProphet** | > 1–2 years | High | Python FastAPI Microservice | Holiday effects, long-term trends, multi-seasonal hospital patterns |

---

## Recommended Phased Implementation Strategy

### Stage 1: Enhanced In-Process Engine (Node.js) - *Immediate*
* Enhance [`server/utils/ai.js`](file:///f:/medstock-ai/server/utils/ai.js) into a modular `server/services/forecastingService.js`.
* Add **Demand Pattern Classification**:
  * Calculate Coefficient of Variation ($CV^2$) and Average Demand Interval ($ADI$).
  * If $ADI \ge 1.32$ or $CV^2 \ge 0.49$ (intermittent demand) $\rightarrow$ Execute **Croston's Method**.
  * Else $\rightarrow$ Execute **Holt's Damped Smoothing**.
* Implement **Batch Expiry Runout Projections** that simulate First-Expiry-First-Out (FEFO) consumption against forecasted velocity.

### Stage 2: Machine Learning Microservice (Python / FastAPI) - *Future Scale*
* When a hospital accumulates > 6 months of daily transaction logs:
  * Deploy a lightweight microservice (`fastapi` + `scikit-learn` / `lightgbm`).
  * Train gradient-boosted decision trees using rich hospital features:
    * Day of week, day of month.
    * Hospital OPD patient footfall.
    * Doctor specialty shifts (e.g., pediatric vs. orthopedic clinic days).
    * Local temperature / weather indicators.
* The Node.js backend queries this microservice via an internal REST API or message queue, preserving clean separation of concerns.
